HAPTIC SEWABLE PCB FABRICATION PACK (FOR 00LEGENDARY / DIGITAL FIBER)
=====================================================================

Included Boards (each folder contains Gerbers/, BOM_JLCPCB.csv, and CPL_JLCPCB.csv):
  01_Haptic_Motor_10mm       - 10mm ERM coin motor 2-pad sewable breakout (18x12mm)
  02_Haptic_Motor_12mm       - 12mm LRA/ERM coin motor 2-pad sewable breakout (21x14mm)
  03_DevKit_Haptic_1LED      - 10mm motor + 1x WS2812B-2020 LED (Hardware In Loop, 22x22mm)
  04_DevKit_Haptic_4LED      - 10mm motor + 4x WS2812B-2020 LEDs (Hardware In Loop, 26x26mm)
  05_DevKit_Haptic_6LED_Ring - 10mm motor + 6x WS2812B-2020 intensity ring (28x28mm)
  06_Edge_Port_8Pin          - 8-pin washable edge connector breakout (45x14mm)
  07_Edge_Port_16Pin         - 16-pin washable edge connector breakout (78x14mm)

Recommended PCB Fab Specs (JLCPCB / PCBWay):
  - Layers: 2-layer
  - Thickness: 0.8mm or 1.0mm FR-4 (or Flex Polyimide for ultra-soft drape)
  - Surface Finish: ENIG (Immersion Gold) strongly recommended for low-resistance
    washable conductive thread contact and corrosion resistance.
  - Copper Weight: 1 oz
  - Solder Mask: Matte Black
  - Sew-Through Holes: 1.8mm PTH inside 3.2mm exposed ENIG annular rings.

Assembly & Waterproofing Notes:
  - D1 (1N4148W SOD-123) prevents ghosting in Row/Col multiplexed matrices.
    For Common-GND Direct or Individual-Pair wiring, replace D1 with a 0-ohm jumper.
  - Solder coin motor leads to the two central rectangular pads, then encapsulate
    the motor and solder joints with flexible silicone (e.g., Sil-Poxy / RTV) for washability.
  - For DevKit LED boards, use optically clear silicone over the WS2812B-2020 LEDs.
