"""Render the clean picture for the caption pass."""
import bpy as b
s=b.context.scene
prefs=b.context.preferences.addons['cycles'].preferences
prefs.compute_device_type='OPTIX'
for d in prefs.get_devices_for_type('OPTIX'): d.use=d.type=='OPTIX'
s.cycles.device='GPU'
s.render.use_sequencer=False
s.frame_start,s.frame_end=1,1296
s.render.image_settings.file_format='FFMPEG'
s.render.ffmpeg.format='MPEG4'
s.render.ffmpeg.codec='H264'
s.render.ffmpeg.constant_rate_factor='HIGH'
s.render.filepath='//Clean7.mp4'
b.ops.render.render(animation=True)
