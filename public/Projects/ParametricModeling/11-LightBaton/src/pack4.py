import bpy as b,os
s=b.context.scene
s.frame_set(1)
seq=s.sequence_editor_create()
seq.sequences.new_sound('Pulse',os.path.abspath('V4.wav'),1,1)
b.ops.file.pack_all()
s.render.use_sequencer=False
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Version4.blend'))
