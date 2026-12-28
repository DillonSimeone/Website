"""Make smaller GMR experiments from the local convert.py Q4 graph."""
import argparse
from pathlib import Path
import numpy as np
import onnx
from onnx import numpy_helper as nh


def resize_grid(grid, side):
    # Bilinear sampling at patch centers. Special tokens live outside this grid.
    assert grid.shape == (1, 18, 18, 1024)
    x = (np.arange(side) + .5) * 18 / side - .5
    lo = x.astype(int)
    hi = np.minimum(lo + 1, 17)
    w = (x - lo).astype(grid.dtype)
    rows = grid[:, lo] + (grid[:, hi] - grid[:, lo]) * w[:, None, None]
    return rows[:, :, lo] + (rows[:, :, hi] - rows[:, :, lo]) * w[:, None]


def generate(spec):
    # Example 196-18-21 skips encoder blocks 18 and 21 (one-based).
    size, *skip = map(int, spec.split('-'))
    if size not in range(140, 253, 14) or not set(skip) <= set(range(1, 25)):
        raise ValueError(spec)
    if len(set(skip)) != len(skip) or len(skip) == 24:
        raise ValueError(spec)
    model = onnx.load('gmr-q4.onnx')
    g = model.graph
    assert len(g.node) == 2343 and g.node[1326].output[0] == 't1812'
    for block in sorted(skip, reverse=True):
        first = 7 + 55 * (block - 1)
        last = first + 54
        src = g.node[first].input[0]
        dst = g.node[last].output[0]
        assert g.node[first+34].input[1] == src
        assert g.node[last].input[1] == g.node[first+34].output[0]
        del g.node[first:last+1]
        for node in g.node:
            for j, name in enumerate(node.input):
                if name == dst:
                    node.input[j] = src
    used = {name for node in g.node for name in node.input}
    side = size // 14
    for i in (1, 2):
        g.input[0].type.tensor_type.shape.dim[i].dim_value = size
    for i in reversed(range(len(g.initializer))):
        t = g.initializer[i]
        if t.name not in used:
            del g.initializer[i]
        elif t.name == 't501':
            t.CopyFrom(nh.from_array(resize_grid(nh.to_array(t), side), t.name))
        elif t.name.endswith('dims'):
            shape = nh.to_array(t).copy()
            # Spatial tokens, then two encoder tokens and one extra decoder token.
            shape[np.isin(shape, [324, 326, 327])] += side**2 - 324
            t.CopyFrom(nh.from_array(shape, t.name))
    onnx.checker.check_model(model)
    path = Path('gmr-' + spec + '.onnx')
    onnx.save(model, path)
    print(path, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('variants', nargs='+', help='pixel size followed by optional -block numbers')
    for variant in parser.parse_args().variants:
        generate(variant)
