interface TrailParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  isStar: boolean;
  life: number;
  maxLife: number;
}

const TRAIL_COLORS = ['#fff5cc', '#ffd166', '#cfeaff', '#ffe3a8'];

/**
 * 鼠标魔法星尘拖尾粒子系统
 */
export class StarTrailSystem {
  private particles: TrailParticle[] = [];
  private emitAccum = 0;

  public emit(x: number, y: number, vx: number, vy: number, dt: number): void {
    const speed = Math.hypot(vx, vy);
    if (speed < 35) return;

    this.emitAccum += dt * Math.min(85, speed * 0.14);
    while (this.emitAccum >= 1) {
      this.emitAccum -= 1;
      if (this.particles.length >= 110) break;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: -vx * 0.04 + (Math.random() - 0.5) * 26,
        vy: -vy * 0.04 + (Math.random() - 0.5) * 22 + 12,
        size: 1.5 + Math.random() * 2.8,
        color: TRAIL_COLORS[Math.floor(Math.random() * TRAIL_COLORS.length)],
        isStar: Math.random() < 0.36,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
      });
    }
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 18 * dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (this.particles.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = p.color;
      if (p.isStar) {
        const s = p.size * (0.6 + 0.5 * alpha);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - s * 1.9);
        ctx.lineTo(p.x + s * 0.5, p.y - s * 0.5);
        ctx.lineTo(p.x + s * 1.9, p.y);
        ctx.lineTo(p.x + s * 0.5, p.y + s * 0.5);
        ctx.lineTo(p.x, p.y + s * 1.9);
        ctx.lineTo(p.x - s * 0.5, p.y + s * 0.5);
        ctx.lineTo(p.x - s * 1.9, p.y);
        ctx.lineTo(p.x - s * 0.5, p.y - s * 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
