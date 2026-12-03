// 只保留四个最近触点；每帧返回 vec4(x, y, strength, age) 供 GPU 使用。
export class PointerRipples {
  constructor(size = 4) {
    this.size = size;
    this.points = [];
  }

  add(x, y, now) {
    if (![x,y,now].every(Number.isFinite)) return;
    const last = this.points[0];
    const distance = last ? Math.hypot(x-last.x,y-last.y) : 0;
    const elapsed = last ? Math.max(.016,now-last.time) : .016;
    const speed = Math.min(1,distance/elapsed*.12);
    this.points.unshift({x,y,time:now,force:.28+speed*.55});
    this.points.length = Math.min(this.size,this.points.length);
  }

  values(now) {
    const output = new Float32Array(this.size*4);
    if (!Number.isFinite(now)) return output;
    this.points = this.points.filter(point => now-point.time < .9).slice(0,this.size);
    this.points.forEach((point,index) => {
      const age = Math.max(0,now-point.time), decay = Math.max(0,1-age/.9);
      output.set([point.x,point.y,point.force*decay*decay,age],index*4);
    });
    return output;
  }

  clear() { this.points.length = 0; }
}
