# Monster Hunter Wilds — Uncapped RPG Mod & Vertical Dashboard

Offline single-player MMORPG progression mod for *Monster Hunter Wilds* powered by **REFramework (Lua)** and an external **Express.js + HTML5** dashboard for a vertical second monitor.

## Quick Start
1. **Install REFramework** for *Monster Hunter Wilds* into `E:\SteamLibrary\steamapps\common\MonsterHunterWilds\` (`dinput8.dll`).
2. **Sync Lua scripts** into the game folder:
   ```powershell
   .\sync.ps1
   ```
3. **Start the Vertical Dashboard**:
   ```powershell
   cd dashboard
   npm start
   ```
   Open `http://localhost:3777` on your vertical monitor.
4. **Hot-Reloading**: Edit any `.lua` file, run `.\sync.ps1`, and click **Reset Scripts** in REFramework.
