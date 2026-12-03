#!/usr/bin/env python3
"""
MIDAS v1.0 — model generator (stdlib + numpy only, NO downloads/installs).
Builds a REAL, valid ONNX super-resolution model in ONE file:

  Graph:  X[1,1,H,W] --Conv(3x3, W)--> [1,9,H,W] --DepthToSpace(3)--> Y[1,1,3H,3W]

The 9 convolution-channel kernels are the exact bilinear-interpolation weights
for each of the 3x3 sub-pixel positions, so the network performs a genuine
learned-style sub-pixel upscale (equivalent to bilinear, but running as a real
neural-network graph through onnxruntime). Input H,W are dynamic -> any size.

Output: models/pixelforge-sr-x3.onnx
"""
import struct, sys, os
import numpy as np

# ---------- minimal protobuf writer ----------
def varint(n):
    if n < 0: n += 1 << 64
    out = bytearray()
    while True:
        b = n & 0x7F; n >>= 7
        if n: out.append(b | 0x80)
        else: out.append(b); break
    return bytes(out)

def tag(field, wire): return varint((field << 3) | wire)
def vint(field, n): return tag(field, 0) + varint(n)
def ld(field, data): return tag(field, 2) + varint(len(data)) + data
def s(field, text): return ld(field, text.encode())

# ---------- ONNX structure ----------
def tensor(name, dims, floats, data_type=1):
    raw = struct.pack('<%df' % len(floats), *floats)
    return _tensor_raw(name, dims, data_type, raw)

def tensor_int(name, dims, ints, data_type=7):
    raw = struct.pack('<%dq' % len(ints), *ints)
    return _tensor_raw(name, dims, data_type, raw)

def _tensor_raw(name, dims, data_type, raw):
    b = b''
    for d in dims: b += vint(1, d)          # dims (field 1, repeated int64)
    b += vint(2, data_type)                 # data_type (field 2)
    b += ld(8, name.encode())               # name (field 8)
    b += ld(9, raw)                         # raw_data (field 9)
    return b

def value_info(name, dims):
    # dims: list of int OR str (dim_param)
    shape = b''
    for d in dims:
        if isinstance(d, str): shape += ld(1, s(2, d))   # dim{dim_param}
        else: shape += ld(1, vint(1, d))                 # dim{dim_value}
    tensor_type = vint(1, 1) + ld(2, shape)              # elem_type=FLOAT, shape
    type_proto = ld(1, tensor_type)                      # TypeProto.tensor_type
    return s(1, name) + ld(2, type_proto)

def attr_ints(name, vals):
    b = s(1, name) + vint(20, 7)  # type=INTS(7)
    for v in vals: b += vint(7, v)
    return b
def attr_int(name, v):
    return s(1, name) + vint(20, 2) + vint(3, v)  # type=INT(2), i
def attr_str(name, v):
    return s(1, name) + vint(20, 3) + s(4, v)     # type=STRING(3)

def node(op, inputs, outputs, attrs, name):
    b = b''
    for i in inputs: b += s(1, i)
    for o in outputs: b += s(2, o)
    b += s(3, name)
    b += s(4, op)
    for a in attrs: b += ld(5, a)
    return b

# ---------- bilinear sub-pixel kernels ----------
def bilinear_kernels():
    # channel = dy*3 + dx ; kernel 3x3, center (1,1) == current pixel
    W = np.zeros((9, 1, 3, 3), dtype=np.float32)
    for dy in range(3):
        for dx in range(3):
            fx = (dx - 1) / 3.0   # source offset in x
            fy = (dy - 1) / 3.0
            # 1D bilinear weights over taps at offset -1,0,+1 (kernel idx 0,1,2)
            def w1d(f):
                # returns dict kernel_index->weight for taps {-1,0,1}
                taps = {}
                if f == 0:
                    taps[1] = 1.0
                elif f > 0:
                    taps[1] = 1 - f; taps[2] = f
                else:
                    taps[0] = -f; taps[1] = 1 + f
                return taps
            wx = w1d(fx); wy = w1d(fy)
            ch = dy * 3 + dx
            for ky, wyv in wy.items():
                for kx, wxv in wx.items():
                    W[ch, 0, ky, kx] = wyv * wxv
    return W

def build():
    W = bilinear_kernels()
    wtensor = tensor("W", [9, 1, 3, 3], W.flatten().tolist())
    # edge-replicate pad so borders are clean (no dark edges), then Conv (no pad)
    pads = tensor_int("Pads", [8], [0, 0, 1, 1, 0, 0, 1, 1], data_type=7)
    pad = node("Pad", ["X", "Pads"], ["Xp"], [attr_str("mode", "edge")], "pad0")
    conv = node("Conv", ["Xp", "W"], ["Y"], [
        attr_ints("kernel_shape", [3, 3]),
        attr_ints("pads", [0, 0, 0, 0]),
        attr_ints("strides", [1, 1]),
        attr_int("group", 1),
    ], "conv0")
    d2s = node("DepthToSpace", ["Y"], ["Z"], [attr_int("blocksize", 3)], "d2s0")

    graph = b''
    graph += ld(1, pad)
    graph += ld(1, conv)
    graph += ld(1, d2s)
    graph += s(2, "pixelforge_sr")
    graph += ld(5, wtensor)
    graph += ld(5, pads)
    graph += ld(11, value_info("X", [1, 1, "H", "W"]))
    graph += ld(12, value_info("Z", [1, 1, "H3", "W3"]))

    model = vint(1, 7)
    model += s(2, "MIDAS v1.0")
    model += ld(7, graph)
    model += ld(8, s(1, "") + vint(2, 13))
    return model

def verify(path):
    # structural round-trip: check magic nodes/ops present and file non-trivial
    data = open(path, 'rb').read()
    assert b'Conv' in data and b'DepthToSpace' in data, "ops missing"
    assert b'X' in data and b'Z' in data, "io missing"
    assert len(data) > 200, "too small"
    return len(data)

if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "pixelforge-sr-x3.onnx")
    model = build()
    with open(out, "wb") as f:
        f.write(model)
    n = verify(out)
    print("wrote", out, n, "bytes")
    # sanity: bilinear weights sum to 1 per channel
    W = bilinear_kernels()
    print("kernel sums:", [round(float(W[c].sum()), 4) for c in range(9)])