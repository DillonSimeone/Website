// Shared by the exterior, light-space transmission and endpoint capture.
// Dimensions are local meters, including the fixed portal and the deformed eave.
export const panes=`
flat in vec4 facade; // width, eave, front, side
in vec3 localMeters;
flat in float panelRadius;
float hash(vec2 p){return fract(sin(dot(p,vec2(41.31,73.17)))*1345.37);}
float inside(float d,float aa){return 1.-smoothstep(-aa,aa,d);}
float boxD(vec2 p,vec2 r){return max(abs(p.x)-r.x,abs(p.y)-r.y);}
float archD(vec2 p,float r,float spring,float point){
    vec2 q=vec2(abs(p.x)+point,max(0.,p.y-spring));
    return length(q)-(r+point);
}
struct Bay {
    vec2 q,cell,id;
    float edge,bar,sill,head,course,pier,drop;
    bool ground;
};
Bay elevation(vec2 p,float seed){
    Bay b;
    float clear=facade.y-3.32;
    float floors=max(1.,floor(clear/3.05+.5));
    float story=clear/floors;
    float level=clamp(floor((p.y-3.16)/story),0.,floors-1.);
    b.ground=p.y<3.16;
    bool crown=level==floors-1.;
    bool stained=category.x==3.;
    float style=mod(floor(seed*17.)+detail.w,4.);
    // Lay out whole bays between supports, including the sill overhang.
    // Reserve both halves of side elevations even when the far mesh omits
    // the center post. The front entrance takes priority over blind arches.
    float outer=panelRadius*facade.x;
    bool drum=panelRadius<.15;
    float inner=facade.w>.5&&!drum?.076*facade.x:0.;
    if(b.ground&&facade.z>.5)inner=1.22;
    float span=inner>0.?outer-inner:2.*outer;
    float pitch=stained?1.36-.21*metrics.y:1.78+.53*fract(seed*23.);
    float count=max(1.,floor(span/pitch+.22));
    float w=max(.1,span/count);
    float x=inner>0.?abs(p.x)-inner:p.x+outer;
    float column=clamp(floor(x/w),0.,count-1.);
    b.cell=vec2(w,b.ground?3.16:story);
    b.id=vec2(inner>0.&&p.x<0.?-1.-column:column,b.ground?-1.:level);
    b.q=vec2(x-(column+.5)*w,p.y-(b.ground?1.58:3.16+(level+.5)*story));
    vec2 q=b.q;
    float r=min(w*(stained?.33:.246),.78);
    float halfH=min(b.cell.y*(stained?.375:.312),1.42);
    bool rose=crown&&!b.ground&&!stained&&style==0.;
    bool pointed=stained||style==1.;
    if(b.ground){r=w*.31;halfH=.96;}
    else if(crown&&!stained)halfH*=.74;
    float budget=max(.035,.5*w-.215);
    r=min(r,budget);
    float rise=min(halfH*.76,r*(pointed?1.55:1.));
    float arcHeight=r*(pointed?1.5492:1.);
    vec2 archPoint=vec2(q.x,(q.y-halfH+rise)*arcHeight/max(.01,rise));
    float arch=archD(archPoint,r,0.,pointed?r*.7:0.);
    b.edge=max(-q.y-halfH,arch);
    if(style==3.&&!stained&&!b.ground)b.edge=boxD(q,vec2(r,halfH));
    float bar=min(abs(q.x),abs(q.y-halfH*.25));
    if(style==0.)bar=min(abs(abs(q.x)-r*.35),abs(q.y-halfH*.32));
    if(style==3.)bar=min(bar,abs(mod(q.y+.122,.244)-.122));
    if(style==2.)bar=abs(q.y-halfH*.25);
    if(rose){
        r=min(budget,min(.345*w,.31*story));
        halfH=r;
        b.edge=length(q)-r;
        bar=min(min(abs(q.x),abs(q.y)),min(abs(abs(q.x)-abs(q.y))*.707,abs(length(q)-r*.54)));
    }
    if(stained){
        vec2 diamond=abs(fract(vec2(q.x+q.y,q.x-q.y)*2.2+.5)-.5);
        bar=min(min(diamond.x,diamond.y)*.32,abs(length(q-vec2(0,halfH*.45))-r*.48));
    }
    b.bar=bar-(stained?.012:.026);
    b.drop=-q.y-halfH-.073;
    b.sill=boxD(q+vec2(0,halfH+.073),vec2(r+.17,.065));
    b.head=boxD(q-vec2(0,halfH+.063),vec2(r+.12,.045));
    if(rose||style!=3.||stained||b.ground)b.head=abs(b.edge-.118)-.022;
    // Leave a solid spandrel where a floor crosses the shoulder of a
    // stepped shaft. Twin front towers occupy the upper front corners.
    float centerY=p.y-q.y;
    float shoulder=facade.y*(.5/.68);
    bool cut=(detail.w==2.||detail.w==3.)&&abs(centerY-shoulder)<halfH+.16;
    bool tower=detail.w==4.&&facade.z>.5&&centerY+halfH+.16>shoulder;
    if(cut||tower||w<.69){
        b.edge=10.;
        b.sill=10.;
        b.head=10.;
    }
    b.course=b.cell.y*.5-abs(q.y);
    b.pier=.5*w-abs(q.x);
    return b;
}
vec4 glazing(Bay b,float seed,float aa){
    if(b.ground||detail.x!=0.)return vec4(0);
    float opening=inside(b.edge+.038,aa);
    float clear=smoothstep(-aa,aa,b.bar);
    vec3 glass;
    if(category.x==3.){
        float tint=hash(b.id+seed+floor(b.q*3.)*.17);
        glass=tint<.45?vec3(.95,.27,.034):tint<.72?vec3(.46,.046,.078):vec3(.23,.063,.39);
    }else{
        float lit=hash(b.id+seed);
        glass=mix(vec3(.052,.084,.13),vec3(.92,.37,.095),smoothstep(.38,.87,lit));
    }
    return vec4(glass*clear,opening);
}
vec4 pane(vec2 p,float seed){
    float aa=clamp(.52*length(fwidth(p)),.005,.18);
    if(detail.x!=0.||p.y<3.16)return vec4(0);
    return glazing(elevation(p,seed),seed,aa);
}
// Only complete exterior bays transmit light into the room.
uniform float uRoomCeiling;
bool completeBay(Bay b,vec2 p){
    return b.ground||p.y-b.q.y+.5*b.cell.y<=uRoomCeiling+.02;
}
vec4 roomPane(vec2 p,float seed){
    vec4 g=pane(p,seed);
    return completeBay(elevation(p,seed),p)?g:vec4(0);
}
`;

export const finishes=`
// h is relief in meters. Differentiating the final height preserves gradients
// through the seams, including the bevel where two materials meet.
struct Skin {vec3 pigment; float rough,metal,h;};
struct Finish {Skin skin; float ao,wear,pattern;};
float border(float distanceToEdge,float relief,float grain,float width){
    return smoothstep(-width,width,distanceToEdge+relief+grain*width*.62);
}
void layer(inout Finish f,Skin coat,float weight){
    if(weight<=0.)return;
    f.pattern*=1.-weight;
    if(weight>=1.){f.skin=coat;return;}
    f.skin.pigment=mix(f.skin.pigment,coat.pigment,weight);
    f.skin.rough=mix(f.skin.rough,coat.rough,weight);
    f.skin.metal=mix(f.skin.metal,coat.metal,weight);
    f.skin.h=mix(f.skin.h,coat.h,weight);
}
float ridgeMask(float d,float halfWidth,float aa){
    return inside(abs(d)-halfWidth,aa);
}
float streak(vec2 p,float seed){
    float warp=sin(.87*p.y+seed+sin(p.x*2.));
    return .55*sin(4.1*p.x+.48*warp+seed)+.30*sin(12.7*p.x+.27*warp)+.15*sin(27.*p.x+.34*p.y);
}
void finishSurface(out Finish f,Skin wall,Bay b,vec2 p,float seed,float aa,float fine,float relief){
    float y=p.y, top=facade.y-y;
    float grain=fine>0.?streak(p,seed):0.;
    float width=.048+aa;
    float noise=.5+.5*grain;
    float contact=smoothstep(.0,.38,y);
    f=Finish(wall,.32+.68*contact,0.,1.);
    bool brass=category.x==2.||category.x==3.;
    Skin trim=Skin(brass?vec3(.57,.30,.092):vec3(.112,.122,.15),.34,.89,.022);
    Skin iron=Skin(vec3(.074,.084,.104),.48,.79,.008);
    if(detail.x>=2.){
        // Standing seams on copper and spires, staggered courses on slate.
        bool copper=category.x!=0.&&fract(seed)>.36;
        Skin roof=Skin(vec3(.046,.057,.092),.64,.16,.012);
        if(copper)roof=Skin(vec3(.042,.22,.185),.46,.68,.009);
        if(detail.x==3.)roof=Skin(vec3(.62,.34,.09),.29,.94,.009);
        if(fine==0.){f.skin=roof;return;}
        vec2 tile=abs(norm.y)>.94?localMeters.xz:p;
        float course=tile.y/.31;
        float joint=abs(fract(tile.x/.39+(copper?0.:.5*mod(floor(course),2.))+.5)-.5)*.39;
        float seam=ridgeMask(joint,.022,aa)*fine;
        float lap=ridgeMask(fract(course)*.31,.024,aa)*fine;
        roof.h+=copper?.027*seam:.014*lap-.009*seam;
        roof.pigment*=1.+fine*(-.14+.16*noise)+(copper?.24*seam:-.38*seam-.25*lap);
        f.skin=roof;
        f.pattern=0.;
        f.wear=seam*(copper?1.:.12);
        float rim=border(.11-abs(top),roof.h,grain,width);
        layer(f,trim,rim*fine);
        return;
    }
    if(fine==0.){
        if(detail.x==1.)f.skin=iron;
        return;
    }
    if(detail.x==1.){
        // Measure distance from the corner posts or the central side buttress.
        vec2 post=abs(localMeters.xz);
        float center=.4*facade.x;
        float u=abs((facade.w>.5?post.y:post.x)-center);
        u=min(u,facade.w>.5?post.y:post.x);
        float edge=ridgeMask(u-.054*facade.x,.034,aa)*fine;
        float collar=ridgeMask(mod(y+.94,1.88)-.94,.058,aa);
        f.skin=iron;
        f.pattern=0.;
        f.skin.h+=.012*edge;
        f.wear=edge;
        f.ao*=.72+.28*smoothstep(.0,.13,max(post.x,post.y)-.41*facade.x);
        layer(f,trim,border(.45*width-(1.-collar)*width*2.,.01*edge,grain,width));
    }else{
        float corner=.347*facade.x-abs(p.x);
        // Side buttresses rise to 0.48 of the instance height.
        if(facade.w>.5)corner=min(corner,max(abs(p.x)-.058*facade.x,y-.706*facade.y));
        float pier=abs(b.pier)-.064;
        float course=abs(b.course)-.082;
        float band=min(pier,course);
        float cornice=top-.235;
        float runoff=max(0.,.56+.64*grain);
        float under=1.-smoothstep(.18,.55,top);
        f.ao*=1.-.48*under;
        f.ao*=.51+.49*smoothstep(.0,.21,corner);
        float seam=min(band,cornice);
        float portal=archD(vec2(p.x,(y-2.45)*1.85),.91,0.,0.);
        float surround=facade.z>.5?portal-.235:100.;
        float key=facade.z>.5?boxD(vec2(p.x,y-3.),vec2(.122+.06*(y-3.),.17)):100.;
        float recess=inside(b.edge,aa);
        float sill=min(b.sill,b.head);
        float frame=min(abs(b.edge)-.109,sill);
        if(b.ground&&surround<.36){
            float available=smoothstep(.015,.30,surround);
            frame=max(frame,.16-.48*available);
            recess*=available;
        }
        float rim=min(corner,min(frame,min(surround,key)));
        float roll=max(ridgeMask(b.edge-.066,.027,aa)*smoothstep(.05,.33,surround),
            facade.z>.5?ridgeMask(portal-.122,.032,aa):0.);
        float reliefBias=relief+.012*roll;
        float rail=border(-seam,reliefBias,grain,width);
        // Only resolve additional trim profiles inside their narrow support.
        if(rail>0.){
            trim.h+=fine*(.018*ridgeMask(seam+.04,.024,aa)+.012*inside(course,aa));
            layer(f,trim,rail);
            f.wear=rail*ridgeMask(seam,.036,aa);
        }
        float molding=border(-rim,reliefBias,grain,width*.74);
        if(molding>0.){
            float keystone=inside(key,aa);
            float lip=inside(sill,aa)*smoothstep(.015,.30,surround);
            iron.h+=fine*(.021*roll+.026*lip+.032*keystone);
            iron.pigment+=vec3(.16,.11,.063)*keystone;
            iron.pigment+=vec3(.047,.038,.026)*ridgeMask(portal-.123,.075,aa)*facade.z;
            layer(f,iron,molding);
            f.wear=max(f.wear,molding*(.67*roll+.32*ridgeMask(rim,.032,aa)));
        }
        f.skin.h-=fine*.052*recess;
        f.ao*=1.-recess*(.34+.50*inside(-b.edge-.155,aa));
        f.ao*=1.-.36*inside(b.sill-.12,aa)*smoothstep(.035,.095,b.drop)*smoothstep(.01,.28,surround);
        f.ao*=1.-.34*inside(b.course-.19,aa)*smoothstep(.0,.1,b.q.y);
        // Water gathers on lips and trails vertically below them.
        float belowSill=(1.-smoothstep(.0,.14+.47*runoff,b.sill))*smoothstep(.0,.10,b.drop);
        float stain=max(belowSill,1.-smoothstep(.11,.38+.92*runoff,top));
        stain=max(stain,smoothstep(.0,.15,b.q.y)*(1.-smoothstep(.04,.30+.52*runoff,b.course)));
        if(stain>0.){
            float tarnish=stain*noise*(.25+.31*fine);
            f.skin.pigment=mix(f.skin.pigment,category.x==0.?vec3(.031,.148,.125):vec3(.038,.035,.045),tarnish);
            f.skin.rough+=.21*tarnish;
            f.skin.metal*=1.-.58*tarnish;
        }
    }
    if(y<1.42+aa){
        vec2 block=vec2(p.x/.83,y/.355);
        block.x+=.5*mod(floor(block.y),2.);
        vec2 joint=abs(fract(block+.5)-.5)*vec2(.83,.355);
        float grout=ridgeMask(min(joint.x,joint.y),.015,aa)*fine;
        Skin stone=Skin(vec3(.058,.055,.071)*(.81+.28*noise-.52*grout),.77,.065,.012-.015*grout);
        float plinth=border(.91+.078*grain-y,stone.h-f.skin.h+relief,grain,.123+aa);
        layer(f,stone,plinth);
        f.ao*=1.-.37*grout*plinth;
        f.wear*=1.-plinth;
    }
    if(fine<1.){
        if(detail.x==1.)layer(f,iron,1.-fine);
        else layer(f,wall,1.-fine);
    }
}
`;
