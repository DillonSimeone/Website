import bpy as b,os
s=b.context.scene
desk=next(o for o in s.objects if o.type=='MESH' and abs(o.location.x+1.85)<.0001 and abs(o.location.z-.72)<.0001)
desk.dimensions.x=.46
s.frame_set(1)
seq=s.sequence_editor_create()
track=seq.sequences.new_sound('Pulse',os.path.abspath('V3.wav'),1,1)
b.ops.file.pack_all()
s.render.use_sequencer=False
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Version3.blend'))
s.frame_set(546)
s.render.filepath=os.path.abspath('corrected546.png')
b.ops.render.render(write_still=True)
