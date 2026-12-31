export const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`

/** Trộn tối đa 8 khung hình gốc trong không gian sáng tuyến tính, để vệt đèn khi nhoè vẫn rực. */
export const MIX = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D f0,f1,f2,f3,f4,f5,f6,f7; uniform float w[8];
vec3 l(sampler2D s){ vec3 c = texture(s, vec2(uv.x,1.-uv.y)).rgb; return c*c; }
void main(){
  vec3 c = l(f0)*w[0];
  if(w[1]>0.) c+=l(f1)*w[1]; if(w[2]>0.) c+=l(f2)*w[2]; if(w[3]>0.) c+=l(f3)*w[3];
  if(w[4]>0.) c+=l(f4)*w[4]; if(w[5]>0.) c+=l(f5)*w[5]; if(w[6]>0.) c+=l(f6)*w[6]; if(w[7]>0.) c+=l(f7)*w[7];
  o = vec4(sqrt(c),1.);
}`

/** Lọc vùng sáng rồi làm mờ, dùng cho hiệu ứng toả sáng. */
export const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D src; uniform vec2 dir; uniform float cut;
void main(){
  vec3 s = vec3(0.); float t = 0.;
  for(int i=-8;i<=8;i++){ float k = exp(-float(i*i)/28.); vec3 c = texture(src, uv+dir*float(i)).rgb;
    if(cut>0.){ float m = max(c.r,max(c.g,c.b)); c *= smoothstep(cut,1.,m); }
    s += c*k; t += k; }
  o = vec4(s/t,1.);
}`

export const FINAL = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D img, bloom, over;
uniform vec2 res; uniform float time, zoom, spin, glow, flash, rgb, sparkle, leak, grain, vign;
uniform vec3 gain, lift; uniform float sat, con, gam; uniform float mirror; uniform vec2 shake;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
// Soi gương: người ở giữa hiện thành hai người đối xứng.
vec2 fold(vec2 q){ return mirror>.5 ? vec2(abs(q.x-.5)+.25, q.y) : q; }
vec3 pick(vec2 q){
  q = fold(q);
  if(rgb<=0.) return texture(img,q).rgb;
  vec2 d = (q-.5)*rgb;
  return vec3(texture(img,q+d).r, texture(img,q).g, texture(img,q-d).b);
}
// Hạt sáng hình sao bốn cánh, nhấp nháy, bay chậm lên trên.
float stars(vec2 q, float n, float seed){
  vec2 g = q*vec2(n, n*res.y/res.x) + vec2(0., -time*.35);
  vec2 c = floor(g), f = fract(g)-.5; float r = h(c+seed);
  if(r<.74) return 0.;
  f -= (vec2(h(c+seed+3.),h(c+seed+7.))-.5)*.6;
  float tw = pow(max(0.,sin(time*(2.+3.*h(c+9.))+r*40.)),6.);
  float cross_ = .0035/(abs(f.x)*abs(f.y)*18.+.012) * smoothstep(.34,.0,length(f));
  return (cross_ + .012/(dot(f,f)*60.+.02)*smoothstep(.3,0.,length(f)))*tw;
}
void main(){
  vec2 q = (uv-.5)/zoom + .5 + shake;
  vec3 c;
  if(spin>0.){
    // Nhoè toả từ tâm: giữa hình còn rõ, mép hình kéo vệt.
    c = vec3(0.); float j = h(gl_FragCoord.xy)-.5;
    vec2 d = q-vec2(.5,.52); float r = smoothstep(.12,.7,length(d*vec2(1.,.8)));
    for(int i=0;i<12;i++){ float k = (float(i)+.5+j)/12.-.5; c += pick(vec2(.5,.52)+d*(1.+k*spin*r)); }
    c /= 12.;
  } else c = pick(q);
  if(glow>0.){ vec3 b = texture(bloom,fold(q)).rgb*glow; c = 1.-(1.-c)*(1.-min(b,1.)); }
  c = pow(max(c*gain+lift,0.), vec3(gam));
  c = mix(vec3(dot(c,vec3(.2126,.7152,.0722))), c, sat);
  c = clamp(c,0.,1.); c = mix(c, c*c*(3.-2.*c), con);
  if(leak>0.){
    float a = uv.x*.8+uv.y*.6; float p = fract(time*.16)*3.4-1.;
    float k = exp(-pow((a-p)*2.6,2.));
    vec3 l = mix(vec3(1.,.35,.1), vec3(1.,.15,.55), .5+.5*sin(time*.9+uv.y*3.))*k*leak;
    c = 1.-(1.-c)*(1.-l);
  }
  if(sparkle>0.){ float s = stars(uv,7.,1.)+stars(uv+.37,11.,5.)*.7; c += vec3(1.,.93,.78)*s*1.8*sparkle; }
  c *= 1.-vign*smoothstep(.35,.95,length((uv-.5)*vec2(.95,1.05)));
  c += (h(gl_FragCoord.xy+fract(time)*97.)-.5)*grain;
  c = mix(c, vec3(1.,.98,.95), flash);
  vec4 t = texture(over, vec2(uv.x,1.-uv.y));
  o = vec4(clamp(c,0.,1.)*(1.-t.a)+t.rgb, 1.);
}`
