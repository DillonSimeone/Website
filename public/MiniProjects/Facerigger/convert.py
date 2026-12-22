# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["tflite==2.18.0", "onnx==1.17.0", "numpy>=2,<3"]
# ///
"""Convert the fixed batch-one, RGB inference signature of Google's GMR v4.0."""
from pathlib import Path
import hashlib
import numpy as np
import tflite as t
import onnx
from onnx import helper as h, numpy_helper as nh
root = Path(__file__).resolve().parent
b=np.memmap(root/'gmr-model.tflite',mode='r',dtype='u1')
if hashlib.sha256(b).hexdigest() != '6ad55f8ce0404940b7ac1da758ec7a663f7b433de20f6d3146c41506ddf7e877':
    raise ValueError('Expected the original Google GMR v4.0 head checkpoint')
m=t.Model.GetRootAsModel(b,0)
g=m.Subgraphs(0)
T=g.Tensors
names={v:k for k,v in vars(t.BuiltinOperator).items() if isinstance(v,int)}
ops=[g.Operators(i) for i in range(g.OperatorsLength())]
def name(o):return names[m.OperatorCodes(o.OpcodeIndex()).BuiltinCode()]
def shape(i):return list(map(int,T(i).ShapeAsNumpy())) if T(i).ShapeLength() else []
def val(i):
 a=m.Buffers(T(i).Buffer())
 return np.frombuffer(b,dtype={0:'f4',2:'i4'}[T(i).Type()],offset=a.Offset(),count=a.Size()//4).reshape(shape(i))
def opts(o,cl):
 a=getattr(t,cl+'Options')()
 u=o.BuiltinOptions()
 a.Init(u.Bytes,u.Pos)
 return a

nodes, constants = [], {}
ms = "com.microsoft"
def const(key, data):
    if key not in constants:
        constants[key] = nh.from_array(np.asarray(data), key)
    return key

def key(i):
    return 't'+str(i)

def tensor(i):
    if m.Buffers(T(i).Buffer()).Size():
        return const(key(i),val(i))
    return key(i)

def node(op, inputs, output, **attrs):
    nodes.append(h.make_node(op, inputs, [output] if isinstance(output,str) else output, **attrs))
    return output

def linear(x, index, out):
    w = val(index)
    n,k = w.shape
    if n < 1024:
        return node('MatMul',[x,const(key(index),w.T)],out)
    # Signed scale places the largest magnitude on -8. ORT uses implicit zero 8.
    blocks = w.reshape(n,k//32,32)
    lo,hi = blocks.min(-1),blocks.max(-1)
    scales = np.where(abs(lo)>hi,lo,hi)/-8
    scales[scales==0]=1
    q = np.clip(np.rint(blocks/scales[...,None])+8,0,15).astype('u1')
    packed = q[...,::2] | (q[...,1::2]<<4)
    return node('MatMulNBits',[x,const(key(index),packed),const(key(index)+'s',scales.flatten())],
                out,domain=ms,K=k,N=n,bits=4,block_size=32)

for o in ops:
    op = name(o)
    ids = list(o.InputsAsNumpy())
    dst = o.Outputs(0)
    y = key(dst)
    def arr(tag, data):
        return const(y+tag,np.asarray(data,dtype='i8'))
    if op=='SPLIT':
        axis=int(val(ids[0]))
        sizes=arr('sizes',[shape(i)[axis] for i in o.OutputsAsNumpy()])
        node('Split',[tensor(ids[1]),sizes],list(map(key,o.OutputsAsNumpy())),axis=axis)
        continue
    x = tensor(ids[0])
    if op=='CAST':
        node('Cast',[x],y,to=1)
    elif op=='CONV_2D':
        a=node('Transpose',[x],y+'in',perm=[0,3,1,2])
        w=const(y+'w',val(ids[1]).transpose(0,3,1,2))
        c=node('Conv',[a,w,tensor(ids[2])],y+'c',strides=[14,14],kernel_shape=[14,14],dilations=[1,1],pads=[0,0,0,0],group=1)
        node('Transpose',[c],y,perm=[0,2,3,1])
    elif op=='FULLY_CONNECTED':
        if not opts(o,'FullyConnected').KeepNumDims():
            x=node('Reshape',[x,arr('dims',[-1,shape(ids[1])[1]])],y+'in')
        bias=len(ids)>2 and ids[2]>=0
        z=linear(x,ids[1],y+'mm' if bias else y)
        if bias:
            node('Add',[z,tensor(ids[2])],y)
    elif op=='BATCH_MATMUL':
        a=opts(o,'BatchMatMul')
        def adj(i,flag):
            p=list(range(len(shape(i))))
            p[-2:]=p[-2:][::-1]
            return node('Transpose',[tensor(i)],y+'adj'+key(i),perm=p) if flag else tensor(i)
        node('MatMul',[adj(ids[0],a.AdjX()),adj(ids[1],a.AdjY())],y)
    elif op=='RESHAPE':
        node('Reshape',[x,arr('dims',shape(dst))],y)
    elif op=='TRANSPOSE':
        node('Transpose',[x],y,perm=val(ids[1]).tolist())
    elif op=='MEAN':
        node('ReduceMean',[x],y,axes=val(ids[1]).reshape(-1).tolist(),keepdims=int(opts(o,'Reducer').KeepDims()))
    elif op=='GELU':
        node('FastGelu',[x],y,domain=ms)
    elif op=='SQUARE':
        node('Mul',[x,x],y)
    elif op=='RSQRT':
        node('Reciprocal',[node('Sqrt',[x],y+'root')],y)
    elif op=='SLICE':
        start=val(ids[1])
        node('Slice',[x,arr('start',start),arr('end',start+shape(dst))],y)
    elif op=='CONCATENATION':
        node('Concat',list(map(tensor,ids)),y,axis=opts(o,'Concatenation').Axis())
    elif op=='PACK':
        axis=opts(o,'Pack').Axis()
        parts=[node('Unsqueeze',[tensor(i),arr('axis',[axis])],y+'u'+key(i)) for i in ids]
        node('Concat',parts,y,axis=axis)
    else:
        assert op in 'MUL ADD SUB MAXIMUM SOFTMAX ABS NEG EXP LOG RELU DIV'.split(),op
        node('Max' if op=='MAXIMUM' else op.title(),list(map(tensor,ids)),y)

outputs=[]
for i,label in zip(g.OutputsAsNumpy(),['expression','rotations','translation','identity']):
    node('Identity',[tensor(i)],label)
    outputs.append(h.make_tensor_value_info(label,1,shape(i)))
graph=h.make_graph(nodes,'GMR v4',[h.make_tensor_value_info('t0',2,shape(0))],outputs,list(constants.values()))
model=h.make_model(graph,opset_imports=[h.make_opsetid('',17),h.make_opsetid(ms,1)],ir_version=9)
output = root/'gmr-q4.onnx'
onnx.checker.check_model(model)
onnx.save(model,output)



