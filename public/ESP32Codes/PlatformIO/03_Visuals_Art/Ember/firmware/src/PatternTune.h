#pragma once
// Order shared with BoardProfiles.patternOptions and the captive portal.
struct PatternTune {
    int speed=100, gain=100, saturation=100, hue=0, contrast=100, trail=0, transition=1600;
    int threshold=0, peak=7000, ramp=1;
    bool changed=false;
    float response(float mad) const {
        if (mad<=threshold) return 0;
        float x=(mad-threshold)/(peak-threshold);
        if(ramp) return fminf(x,1.f);
        // Half cosine on each side of the adjustable maximum.
        if(x>1) x=1+(mad-peak)/(30000-peak);
        return .5f-.5f*cosf(fminf(2.f,x)*3.14159265f);
    }
    void load(JsonArrayConst a) {
        if (a.size()!=7 && a.size()!=10) return;
        if(a.size()==10) {
            threshold=constrain(a[7].as<int>(),0,15000);
            peak=constrain(a[8].as<int>(),threshold+1,29999);
            ramp=a[9].as<int>()!=0;
        }
        speed=constrain(a[0].as<int>(),10,300);
        gain=constrain(a[1].as<int>(),0,250);
        saturation=constrain(a[2].as<int>(),0,150);
        hue=constrain(a[3].as<int>(),0,360);
        contrast=constrain(a[4].as<int>(),10,250);
        trail=constrain(a[5].as<int>(),0,900);
        transition=constrain(a[6].as<int>(),0,6000);
        changed=true;
    }
    void write(JsonArray a) const {
        for(int v:{speed,gain,saturation,hue,contrast,trail,transition,threshold,peak,ramp}) a.add(v);
    }
};
static PatternTune tunes[kShowcaseCount];
