import bpy,sys,time,numpy as np
name,path=sys.argv[1],sys.argv[2]; t=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
for o in bpy.context.scene.objects:
    if o.type=='MESH': 
        print(name,o.name,o.parent and o.parent.name,len(o.data.polygons),[round(x,1) for x in o.dimensions],[round(x,1) for x in o.matrix_world.translation],[m.name for m in o.data.materials])
bpy.ops.wm.save_as_mainfile(filepath=f'/tmp/w/lib_{name}.blend')
print(name,round(time.time()-t),'s')
