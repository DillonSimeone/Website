import bpy as b
import os
s=b.context.scene
seq=s.sequence_editor_create()
track=seq.sequences.new_sound('Pulse',os.path.abspath('Pulse.wav'),1,1)
b.ops.file.pack_all()
s.render.use_sequencer=False
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Commercial.blend'))

