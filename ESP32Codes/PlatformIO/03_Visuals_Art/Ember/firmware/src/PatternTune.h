#pragma once
// Order shared with BoardProfiles.patternOptions and the captive portal.
struct PatternTune {
    int speed=100, gain=100, saturation=100, hue=0, contrast=100, trail=0, transition=1600;
    int threshold=0, peak=7000, ramp=1;
    bool changed=false;
    float response(float mad) const {
        if (!std::isfinite(mad) || mad<=threshold || peak<=threshold) return 0;
        float x=(mad-threshold)/(float)(peak-threshold);
        if(ramp) return fminf(fmaxf(x,0.f),1.f);
        // Half cosine on each side of the adjustable maximum.
        if(x>1 && peak<30000) x=1+(mad-peak)/(float)(30000-peak);
        return .5f-.5f*cosf(fminf(fmaxf(x,0.f),2.f)*3.14159265f);
    }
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
