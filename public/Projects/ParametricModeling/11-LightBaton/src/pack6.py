import bpy as b,os
s=b.context.scene
s.frame_set(1)
seq=s.sequence_editor
for item in list(seq.sequences):seq.sequences.remove(item)
for sound in list(b.data.sounds):b.data.sounds.remove(sound)
seq.sequences.new_sound('Pulse',os.path.abspath('V6.wav'),1,1)
b.ops.file.pack_all()
s.render.use_sequencer=False
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(compress=True,filepath=os.path.abspath('Version6.blend'))

