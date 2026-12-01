import base64,gzip,io,json,os
ops=json.loads(gzip.decompress(base64.b64decode(os.environ['PATCH_B64'])).decode())
for p,ed in ops.items():
    t=io.open(p,encoding='utf-8').read()
    for i1,i2,rep in reversed(ed): t=t[:i1]+rep+t[i2:]
    io.open(p,'w',encoding='utf-8',newline='').write(t)
    print('patched',p,len(t))
