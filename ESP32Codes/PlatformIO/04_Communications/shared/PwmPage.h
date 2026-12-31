#pragma once
const char index_html[] PROGMEM = R"rawliteral(
<!DOCTYPE html><html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { background: black; color: yellow; font-family: sans-serif; margin: 0; padding: 0;
         display: flex; flex-direction: column; align-items: center; }
  .btn-container { width:100%; display:flex; flex-direction:column; align-items:center; }
  .btn-block { width:100%; display:flex; flex-direction:column; align-items:center; }
  .button { background: black; color: yellow; border: 2px solid yellow;
             padding:20px; margin:10px; font-size:1.2em; width:80%; text-align:center;
             user-select:none; transition:0.1s; }
  .button.pressed { background: yellow; color: black; }
  .slider { width:80%; margin:5px 0 10px; }
  #audioMsg { color:yellow; background:black; margin:10px; padding:8px;
              border:2px solid yellow; text-align:center; }
</style>
</head>
<body>
  <div id="audioMsg">Tap to enable mic control</div>
  <div style="margin:10px; width:100%; text-align:center;">
    Audio threshold:<br>
    <input type="range" id="thresholdSlider" class="slider" min="0" max="100" value="10">
  </div>
  <div class="btn-container">
    %BUTTON_SLIDERS%
  </div>
<script>
// JavaScript: setup buttons, mic, and fetch for PWM
window.addEventListener('DOMContentLoaded', ()=>{
  const btnCount = 4;
  const sliders = [], buttons = [], audioEn = [], audioPressed = [];
  const thresholdSlider = document.getElementById('thresholdSlider');
  let micInitiated = false;

  // initialize buttons and sliders
  for(let i=0;i<btnCount;i++){
    sliders[i] = document.getElementById('slider'+i);
    buttons[i] = document.getElementById('btn'+i);
    audioEn[i] = document.getElementById('audioEn'+i);
    audioPressed[i] = false;
    // down and up handlers
    const down = ()=>{ buttons[i].classList.add('pressed'); sendPWM(i, sliders[i].value); };
    const up = ()=>{   buttons[i].classList.remove('pressed'); sendPWM(i, 0); };
    // attach events
    buttons[i].addEventListener('mousedown',down);
    buttons[i].addEventListener('mouseup',up);
    buttons[i].addEventListener('mouseleave',up);
    buttons[i].addEventListener('touchstart',e=>{e.preventDefault();down();});
    buttons[i].addEventListener('touchend',e=>{e.preventDefault();up();});
    sliders[i].addEventListener('input',()=>{
      if(buttons[i].classList.contains('pressed')) sendPWM(i,sliders[i].value);
    });
  }

  // prompt for mic on first user gesture
  function initMic(){
    if(micInitiated) return;
    micInitiated = true;
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
      document.getElementById('audioMsg').innerText='Mic not supported';
      return;
    }
    navigator.mediaDevices.getUserMedia({audio:true})
      .then(stream=>{
        document.getElementById('audioMsg').innerText='Mic enabled';
        setTimeout(()=>{ document.getElementById('audioMsg').innerText=''; },1000);
        const audioCtx = new (window.AudioContext||window.webkitAudioContext)();
        const analyser = audioCtx.createAnalyser();
        analyser.smoothingTimeConstant = 0.8;
        analyser.fftSize = 1024;
        const mic = audioCtx.createMediaStreamSource(stream);
        const proc = audioCtx.createScriptProcessor(2048,1,1);
        mic.connect(analyser);
        analyser.connect(proc);
        proc.connect(audioCtx.destination);
        proc.onaudioprocess = ()=>{
          const data = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteFrequencyData(data);
          let sum=0; for(const v of data) sum+=v;
          let avg=sum/data.length;
          let norm=(avg-40)/(255-40);
          norm=Math.max(0,Math.min(1,norm));
          const thr=thresholdSlider.value/100;
          for(let i=0;i<btnCount;i++){
            if(audioEn[i].checked && norm>thr){
              if(!audioPressed[i]){
                audioPressed[i]=true;
                buttons[i].dispatchEvent(new MouseEvent('mousedown'));
              }
            } else if(audioPressed[i]){
              audioPressed[i]=false;
              buttons[i].dispatchEvent(new MouseEvent('mouseup'));
            }
          }
        };
      })
      .catch(err=>{
        document.getElementById('audioMsg').innerText='Mic access denied';
      });
  }
  window.addEventListener('mousedown',initMic,{once:true});
  window.addEventListener('touchend',initMic,{once:true});
  window.addEventListener('keydown',initMic,{once:true});

  // PWM fetch function
  function sendPWM(pin,val){
    fetch(`/pwm?pin=${pin}&value=${val}`).catch(console.error);
  }
});
</script>
</body>
</html>
)rawliteral";
