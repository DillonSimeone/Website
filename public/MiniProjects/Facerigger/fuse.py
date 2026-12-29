"""Fuse normalization and remove redundant layout conversions in pinned v4 graphs."""
import argparse
import onnx
from onnx import helper, numpy_helper


patterns = [
    'ReduceMean Sub Mul ReduceMean Add Reshape Sqrt Reciprocal Mul Mul Add'.split(),
    'Mul ReduceMean ReduceMean Mul Sub Reshape Sub Add Reshape Sqrt Reciprocal Mul Mul Add'.split()
]


def optimize(source, save=True):
    model = onnx.load(source + '.onnx')
    graph = model.graph
    init = {t.name: t for t in graph.initializer}
    nodes = list(graph.node)
    result = []
    fused = 0
    i = 0
    while i < len(nodes):
        for pattern in patterns:
            chain = nodes[i:i+len(pattern)]
            if [n.op_type for n in chain] != pattern:
                continue
            # Some decoder branches reuse the mean and reciprocal.
            internal = {k for n in chain[:-1] for k in n.output}
            if any(k in internal for n in nodes[i+len(pattern):] for k in n.input):
                continue
            x = chain[0].input[0]
            assert chain[1].input[0] == x
            epsilon = float(numpy_helper.to_array(init[chain[-7].input[1]]))
            inputs = [x]
            for n in (chain[-3], chain[-1]):
                key = n.input[1]
                data = numpy_helper.to_array(init[key])
                assert data.shape[:-1] == (1, 1)
                flat = key + '_flat'
                init[flat] = numpy_helper.from_array(data.reshape(-1), flat)
                inputs.append(flat)
            result.append(helper.make_node('LayerNormalization', inputs, list(chain[-1].output),
                                           axis=-1, epsilon=epsilon))
            i += len(pattern)
            fused += 1
            break
        else:
            result.append(nodes[i])
            i += 1
    if source == 'glr-fp32':
        # Keep residual additions in NCHW through the last convolution.
        assert len(nodes) == 800 and fused == 15
        layout = {}
        trunk = []
        for n in result[:196]:
            if n.op_type == 'Transpose':
                if list(n.attribute[0].ints) == [0, 2, 3, 1]:
                    layout[n.output[0]] = n.input[0]
                    continue
                if n.input[0] in layout:
                    layout[n.output[0]] = layout[n.input[0]]
                    continue
            if n.op_type == 'Add':
                assert all(k in layout for k in n.input)
                layout[n.output[0]] = n.output[0]
            for j, name in enumerate(n.input):
                n.input[j] = layout.get(name, name)
            trunk.append(n)
        assert trunk[-1].output[0] == 't382'
        trunk[-1].output[0] = 'nchw'
        trunk.append(helper.make_node('Transpose',['nchw'],['t382'],perm=[0,2,3,1]))
        result = trunk + result[196:]
    else:
        assert len(nodes) == 2343 and fused == 78
    used = {k for n in result for k in n.input}
    del graph.node[:]
    graph.node.extend(result)
    del graph.initializer[:]
    graph.initializer.extend(t for k,t in init.items() if k in used)
    onnx.checker.check_model(model)
    if save:
        onnx.save(model, source + '-fused.onnx')
    print(source, len(nodes), '->', len(result), 'nodes,', fused, 'norms')
    return model


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--gmr', action='store_true', help='also produce the experimental GMR graph')
    args = parser.parse_args()
    optimize('glr-fp32')
    if args.gmr:
        optimize('gmr-q4')
