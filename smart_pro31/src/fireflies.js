import * as THREE from 'three';

// 曲尾萤火虫只看自然时间；静音、暂停音乐都不会改变它的轨迹。
export class FireflySwarm {
  constructor(reducedMotion = false) {
    this.reduced = Boolean(reducedMotion);
    this.count = 92;
    this.time = 0;
    this.base = new Float32Array(this.count * 3);
    this.positions = new Float32Array(this.count * 3);
    const seeds = new Float32Array(this.count);
    for (let i=0;i<this.count;i++) {
      const side = i%2 ? 1 : -1;
      const x = (Math.random()*2-1)*4.6;
      let y = (Math.random()*2-1)*1.75;
      if (Math.abs(x)<3.5 && Math.abs(y)<.75) y = side*(.85+Math.random()*.65);
      this.base.set([x,y,.2+(Math.random()-.5)*.8],i*3);
      seeds[i] = Math.random()*Math.PI*2;
    }
    this.positions.set(this.base);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSeed',new THREE.BufferAttribute(seeds,1));
    this.material = new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:false,blending:THREE.NormalBlending,
      uniforms:{uTime:{value:0},uDpr:{value:1},uOpacity:{value:0}},
      vertexShader:`
        attribute float aSeed;uniform float uTime,uDpr,uOpacity;varying float vLight;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          float pulse=.5+.5*sin(uTime*1.35+aSeed*3.7);
          vLight=(.25+.75*pulse)*uOpacity;
          gl_PointSize=clamp((3.2+3.8*pulse)*uDpr,2.,12.);
        }`,
      fragmentShader:`
        varying float vLight;
        void main(){
          vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q);if(r>1.)discard;
          float glow=exp(-r*4.5)*.62+exp(-r*16.)*.8;
          gl_FragColor=vec4(1.,.82+.12*vLight,.48+.32*vLight,glow*vLight);
        }`,
    });
    this.points = new THREE.Points(geometry,this.material);
    this.points.name = 'BirthdayFireflies';
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
  }

  show() { this.points.visible = true; }
  clear() { this.points.visible = false; this.material.uniforms.uOpacity.value = 0; }
  setPixelRatio(value) { this.material.uniforms.uDpr.value = value; }
  update(dt) {
    if (!this.points.visible) return;
    const step = Math.max(0,Number.isFinite(dt)?dt:0);
    if (!this.reduced) this.time += step;
    const opacity = this.material.uniforms.uOpacity;
    opacity.value += (1-opacity.value)*(1-Math.exp(-step*2.4));
    this.material.uniforms.uTime.value = this.time;
    if (!this.reduced) {
      for (let i=0;i<this.count;i++) {
        const j=i*3,phase=i*.73;
        this.positions[j]=this.base[j]+Math.sin(this.time*.31+phase)*.14;
        this.positions[j+1]=this.base[j+1]+Math.cos(this.time*.43+phase)*.11;
      }
      this.points.geometry.attributes.position.needsUpdate = true;
    }
  }
  dispose() { this.points.geometry.dispose();this.material.dispose();this.points.removeFromParent(); }
}
