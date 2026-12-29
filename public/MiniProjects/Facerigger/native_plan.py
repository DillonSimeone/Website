"""Compile the pinned full-size Q4 graph to a fixed schedule for native-gmr.mjs.
Pack only a schedule and offsets, sharing the baseline's immutable weight bytes.
"""
from pathlib import Path
import hashlib
import json
import onnx
from onnx import numpy_helper
from fuse import optimize

source = Path('gmr-q4.onnx').read_bytes()
digest = hashlib.sha256(source).hexdigest()
if digest != '756ea8637c7893b90620024da1f79a2e30a038ff3751b5d03f54b6336961407a':
    raise ValueError('Expected pinned full-size Q4 graph. Use convert.py first.')
# The protobuf may not be aligned. Offsets are in bytes.
weights = {}
cursor = 0
for t in onnx.load_model_from_string(source).graph.initializer:
    data = t.raw_data
    # Find the entire serialized tensor before looking for its data. A
    # scalar's byte sequence could otherwise match a preceding header.
    record = t.SerializeToString()
    begin = source.index(record, cursor)
    pos = begin + record.rindex(data)
    assert data and source[pos:pos + len(data)] == data
    weights[t.name] = [pos, len(data)]
    cursor = begin + len(record)

g = optimize('gmr-q4', save=False).graph
nodes = list(g.node)
const = {t.name: numpy_helper.to_array(t) for t in g.initializer}
ops = []
alias = {}
rows = {'t708':326, 't1833':9, 't1826':327}
used = set()
def emit(op, target, *inputs, **params):
    args = [alias.get(x, x).removesuffix('_flat') for x in inputs]
    used.update(x for x in args if x in weights)
    ops.append([op, target, args, params])

emit('patch', 't708', 'rgb', 't705w', 't695', 't501', 't685')
i = 7
while i <= 1240:
    n = nodes[i]
    kind, out = n.op_type, n.output[0]
    x = alias.get(n.input[0], n.input[0])
    if i == 704:
        emit('prefix', 't1826', 't586', 't1825')
        emit('queries', 't1833', 't490','t492','t491','t585','t584')
        i = 724
        continue
    if kind == 'Reshape':
        alias[out] = x
    elif kind == 'LayerNormalization':
        rows[out] = rows[x]
        emit('norm', out, *n.input, m=rows[x])
    elif kind == 'Mul' and x == 't1843':
        # The decoder uses different affine parameters for shared moments.
        out = nodes[i+2].output[0]
        emit('norm', out, 't1826', n.input[1], nodes[i+2].input[1], m=327)
        rows[out] = 327
        i += 2
    elif kind == 'MatMulNBits':
        w = n.input[1]
        k, width = const[w].shape[1]*32, const[w].shape[0]
        args = list(n.input)
        bias = out.endswith('mm')
        if bias:
            i += 1
            assert nodes[i].input[0] == out and nodes[i].op_type == 'Add'
            args.append(nodes[i].input[1])
            out = nodes[i].output[0]
        post = nodes[i+1]
        mode = 'plain'
        if post.op_type in ('Add','FastGelu') and post.input[0] == out:
            mode = post.op_type
            args.extend(post.input[1:])
            out = post.output[0]
            i += 1
        rows[out] = rows[x]
        emit('q4', out, *args, m=rows[x], k=k, n=width, bias=bias, mode=mode)
    elif kind == 'Transpose':
        block = nodes[i:i+8]
        assert [v.op_type for v in block] == 'Transpose Transpose MatMul Softmax Transpose Transpose MatMul Transpose'.split()
        q, key, value = [alias[block[j].input[0]] for j in (0,1,4)]
        out = block[-1].output[0]
        rows[out] = rows[q]
        emit('attention', out, q, key, value, m=rows[q], n=rows[key])
        i += 7
    else:
        raise ValueError((i,kind))
    i += 1

for j, (name, size) in enumerate(zip(['pose','camera','identity','expression'],[24,3,253,383])):
    n = nodes[[1246,1250,1253,1256][j]]
    emit('head',name,'t2594',n.input[1],nodes[[1247,1251,1254,1257][j]].input[1],row=j+4,n=size)
assert sum(op[0]=='q4' for op in ops)==240
assert sum(op[0]=='attention' for op in ops)==43
plan = dict(bytes=len(source),sha256=digest,weights={k:weights[k] for k in sorted(used)},
            camera=[float(const[k].item()) for k in ['t700','t701']],ops=ops)
Path('gmr-plan.json').write_text(json.dumps(plan,separators=(',',':')))
print(len(ops),'steps including 43 attention blocks,',len(ops)+86,'dispatches')
