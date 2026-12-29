#pragma once
// Order shared with BoardProfiles.patternOptions and the captive portal.
struct RenderTune {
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
};
