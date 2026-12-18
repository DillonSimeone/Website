const fs = require('fs');
const path = require('path');
const profiles = require('./public/profiles');
const showcase = path.resolve(__dirname,'../../PlatformIO/03_Visuals_Art/Ember/firmware/src/Showcase.h');

function patterns() {
  return Array.from(fs.readFileSync(showcase,'utf8').matchAll(/^\s*"([^"]+)",$/gm), m=>m[1]);
}

function prepare(project, env, setup) {
  const model = profiles.board(project,env);
  return profiles.encode(model,setup,model?.ember ? patterns() : []);
}

// Isolate per-run files from tracked data/ and regular CLI uploads.
function stage(project, files) {
  const root = path.join(project,'.pio');
  fs.mkdirSync(root,{recursive:true});
  const dir = fs.mkdtempSync(path.join(root,'setup-'));
  const dispose = () => fs.rmSync(dir,{recursive:true,force:true});
  try {
    fs.cpSync(path.join(project,'data'),dir,{recursive:true});
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir,name),JSON.stringify(data));
    }
    return {dir,dispose};
  } catch (err) {
    dispose();
    throw err;
  }
}
module.exports = {patterns,prepare,stage};
