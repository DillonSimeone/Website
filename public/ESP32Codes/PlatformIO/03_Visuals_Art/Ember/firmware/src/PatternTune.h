#pragma once
#include "RenderTune.h"

struct PatternTune : RenderTune {
    void load(JsonArrayConst a) {
        if (a.size()!=7 && a.size()!=10) return;
        int vals[10] = {};
        for (size_t i = 0; i < a.size(); ++i) {
            if (!a[i].is<int>() && !a[i].is<long>() && !a[i].is<float>() && !a[i].is<double>()) return;
            double d = a[i].as<double>();
            if (!std::isfinite(d)) return;
            if (d < -100000.0) d = -100000.0;
            if (d > 100000.0) d = 100000.0;
            vals[i] = (int)d;
        }
        int nextSpeed=constrain(vals[0],10,300);
        int nextGain=constrain(vals[1],0,250);
        int nextSat=constrain(vals[2],0,150);
        int nextHue=constrain(vals[3],0,360);
        int nextContrast=constrain(vals[4],10,250);
        int nextTrail=constrain(vals[5],0,900);
        int nextTrans=constrain(vals[6],0,6000);
        int nextThresh=threshold, nextPeak=peak, nextRamp=ramp;
        if (a.size()==10) {
            nextThresh=constrain(vals[7],0,15000);
            nextPeak=constrain(vals[8],nextThresh+1,29999);
            nextRamp=vals[9]!=0;
        }
        if (nextSpeed!=speed || nextGain!=gain || nextSat!=saturation || nextHue!=hue ||
            nextContrast!=contrast || nextTrail!=trail || nextTrans!=transition ||
            nextThresh!=threshold || nextPeak!=peak || nextRamp!=ramp) {
            speed=nextSpeed; gain=nextGain; saturation=nextSat; hue=nextHue;
            contrast=nextContrast; trail=nextTrail; transition=nextTrans;
            threshold=nextThresh; peak=nextPeak; ramp=nextRamp;
            changed=true;
        }
    }
    void write(JsonArray a) const {
        for(int v:{speed,gain,saturation,hue,contrast,trail,transition,threshold,peak,ramp}) a.add(v);
    }
};
static PatternTune tunes[kShowcaseCount];
