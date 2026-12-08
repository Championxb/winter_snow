import type { SceneAuroraConfig } from '../engine/Wallpapers';

/**
 * 电影级 WebGL 体积北极光渲染引擎（Volumetric Domain-Warped Aurora Curtain Shader）
 * - 主路径（WebGL1 离屏片元着色器，约 0.42× 屏幕宽渲染后平滑双线性合成）：
 *   通过 3D 仰望射线步进（26 层连续体积积分）+ 域扭曲三角波噪声（Tri-Noise Domain Warping），
 *   生成完全连续的像素级发光气体密度场——彻底零多边形接缝、零竖向网格线、零生硬底边描线！
 *   物理光谱从低空明亮通透的电离层翡翠绿/薄荷绿，沿三维翻卷极光幕帘向上自然羽化过渡为
 *   冰青蓝与高空稀薄紫罗兰/微绯紫晕，严格遮挡于 Layer 1 锐利雪山主峰之后。
 * - 安全降级路径（无 WebGL / jsdom 测试环境）：
 *   使用 260×110 低分辨率离屏 Canvas + 多层大半径径向柔光团 + 高斯模糊（blur 12px）
 *   平滑放大合成，同样确保 100% 无接缝、无网格线。
 */

const VERTEX_SHADER_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision highp float;

varying vec2 vUv;

uniform vec2 uResolution;
uniform float uTime;
uniform float uIntensity;
uniform vec2 uParallax;
uniform float uWarmMix;

// 2D 旋转矩阵，用于打破噪声轴向对齐、消除一切规则网格感
mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// 连续平滑三角波（比阶跃哈希更顺滑且自带有机丝绸褶皱感）
float tri(float x) {
  return clamp(abs(fract(x) - 0.5), 0.01, 0.49);
}

vec2 tri2(vec2 p) {
  return vec2(tri(p.x) + tri(p.y), tri(p.y + tri(p.x)));
}

// 域扭曲连续丝带噪声场（Domain-Warped Tri-Noise）：塑造真实极光翻卷、聚散与柔和流光
float triNoise2d(vec2 p, float spd) {
  float z = 1.82;
  float z2 = 2.55;
  float rz = 0.0;
  p *= rot2(p.x * 0.06);
  vec2 bp = p;
  for (int i = 0; i < 4; i++) {
    vec2 dg = tri2(bp * 1.85) * 0.75;
    dg *= rot2(uTime * spd);
    p -= dg / z2;
    bp *= 1.32;
    z2 *= 0.46;
    z *= 0.43;
    p *= 1.22 + (rz - 1.0) * 0.025;
    rz += tri(p.x + tri(p.y)) * z;
    p *= -mat2(0.95534, 0.29552, -0.29552, 0.95534);
  }
  return clamp(1.0 / pow(rz * 28.5, 1.28), 0.0, 0.56);
}

// 极轻量像素抖动，彻底消除体积步进的微弱分层色带
float hash21(vec2 n) {
  return fract(sin(dot(n, vec2(12.9898, 4.1414))) * 43758.5453);
}

void main() {
  // vUv.y: 0 = 天空底部（近山脊）, 1 = 天空顶部（天顶）
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);

  // 构建真实仰望北极夜空的 3D 透视视线向量（斜向舒展、远近层次分明）
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y * 0.92 + 0.06);
  p.x += uParallax.x * 0.22;
  p.y += uParallax.y * 0.08;

  // 轻微斜倾视角，使极光丝带呈自然优雅的斜向翻卷而非死板水平横条
  vec3 rd = normalize(vec3(p.x * 0.86 + p.y * 0.14, p.y * 0.68 + 0.14, 1.08));

  // 体积光幕步进积分（26 层高度切片连续累加，天然形成柔和无接缝的垂直磁力线光帘）
  vec4 accum = vec4(0.0);
  vec4 avgCol = vec4(0.0);
  float jitter = hash21(gl_FragCoord.xy) * 0.85;

  // 随时间缓慢演变的柔和呼吸脉动
  float globalFlow = uTime * 0.062;

  for (int i = 0; i < 26; i++) {
    float fi = float(i);
    float hFrac = fi / 25.0; // 0 = 低空电离峰，1 = 高空稀薄紫晕

    // 3D 仰望射线与高空极光层相交：越往高空交点越平滑抬升，天然拉出柔和发光幕帘
    float planeT = (0.78 + pow(fi + jitter, 1.36) * 0.0115) / (rd.y + 0.34);
    vec2 q = rd.xz * planeT;

    // 叠加轻微斜向大弯曲，让 2~3 道极光带在夜空中自然交错蜿蜒、有聚有散
    vec2 warpedQ = q * vec2(0.88, 1.15);
    warpedQ.y += sin(warpedQ.x * 0.62 + uTime * 0.14) * 0.38;
    warpedQ.x += cos(warpedQ.y * 0.52 - uTime * 0.10) * 0.24;

    float d1 = triNoise2d(warpedQ * 0.92 + vec2(globalFlow, -globalFlow * 0.45), 0.055);
    // 第二道斜向远景丝带，增添交错层次与聚散变化
    vec2 q2 = (q * rot2(0.28)) * vec2(0.75, 1.25) + vec2(-globalFlow * 0.68 + 1.7, globalFlow * 0.32 + 0.8);
    float d2 = triNoise2d(q2 * 0.85, 0.042) * 0.72;

    float density = max(d1, d2 * 0.88) + d1 * d2 * 0.55;

    // 真实极光电离层物理光谱：
    // 低空（hFrac 0.0~0.28）：通透明亮翡翠绿/薄荷绿 (#2effa0)
    // 中空（hFrac 0.28~0.65）：空灵冰青蓝 (#1cd4e8)
    // 高空（hFrac 0.65~1.00）：稀薄紫罗兰/微绯紫 (#8b5cf6 -> #d946ef)
    vec3 colGreen  = mix(vec3(0.14, 0.98, 0.58), vec3(0.42, 0.95, 0.68), uWarmMix * 0.55);
    vec3 colCyan   = mix(vec3(0.10, 0.80, 0.92), vec3(0.48, 0.86, 0.82), uWarmMix * 0.45);
    vec3 colViolet = mix(vec3(0.54, 0.30, 0.94), vec3(0.86, 0.56, 0.66), uWarmMix * 0.50);
    vec3 colCrown  = vec3(0.82, 0.26, 0.68);

    vec3 layerCol = mix(colGreen, colCyan, smoothstep(0.08, 0.42, hFrac));
    layerCol = mix(layerCol, colViolet, smoothstep(0.42, 0.78, hFrac));
    layerCol = mix(layerCol, colCrown, smoothstep(0.76, 1.0, hFrac));

    // 低空下沿柔和自然起亮（无硬线！），高空丝滑衰减消融
    float vertProfile = smoothstep(0.0, 0.14, hFrac) * pow(1.0 - hFrac, 0.88);
    // 平滑插值相邻高度色，避免步进闪烁
    vec4 stepSample = vec4(layerCol * density, density) * vertProfile;
    avgCol = mix(avgCol, stepSample, 0.52);

    accum += avgCol * exp2(-fi * 0.052 - 2.05);
  }

  // 构图边缘与地平线柔和渐隐，使极光自然悬浮在雪山主峰背后的星空中，绝不生硬截断
  float edgeFadeX = smoothstep(0.0, 0.16, uv.x) * smoothstep(1.0, 0.84, uv.x);
  float bottomFade = smoothstep(0.02, 0.24, uv.y);
  float topFade = smoothstep(1.0, 0.76, uv.y);
  float skyMask = edgeFadeX * bottomFade * topFade;

  // 轻微色调映射，保持亮部翡翠绿通透不过曝、暗部如轻烟自然消散
  vec3 finalRgb = accum.rgb * 2.45 * uIntensity * skyMask;
  finalRgb = finalRgb / (1.0 + finalRgb * 0.42);
  // 提升一点自然色域饱和度与纯净度
  finalRgb = pow(max(finalRgb, vec3(0.0)), vec3(0.94));

  float alpha = clamp(max(finalRgb.r, max(finalRgb.g, finalRgb.b)) * 1.18, 0.0, 0.92);
  gl_FragColor = vec4(finalRgb, alpha);
}
`;

export class AuroraRenderer {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private posBuffer: WebGLBuffer | null = null;
  private uniforms: {
    resolution: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    intensity: WebGLUniformLocation | null;
    parallax: WebGLUniformLocation | null;
    warmMix: WebGLUniformLocation | null;
  } | null = null;

  private glInitAttempted = false;
  private glAvailable = false;

  /** 无 WebGL 时的低分辨率高斯柔雾降级离屏画布 */
  private fallbackCanvas: HTMLCanvasElement | null = null;

  /** 返回当前是否已启用 WebGL 体积着色器主路径（供单测与实机验收核验） */
  public isWebGLActive(): boolean {
    return this.glAvailable;
  }

  private ensureWebGL(): boolean {
    if (this.glInitAttempted) return this.glAvailable;
    this.glInitAttempted = true;
    if (typeof document === 'undefined') return false;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 192;
      const gl =
        (canvas.getContext('webgl', {
          alpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          premultipliedAlpha: false,
          preserveDrawingBuffer: false,
        }) as WebGLRenderingContext | null) ||
        (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

      if (!gl) {
        this.markGlobalMode('fallback-2d');
        return false;
      }

      const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (!vs || !fs) {
        this.markGlobalMode('fallback-2d');
        return false;
      }

      const program = gl.createProgram();
      if (!program) {
        this.markGlobalMode('fallback-2d');
        return false;
      }
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        this.markGlobalMode('fallback-2d');
        return false;
      }

      const posBuffer = gl.createBuffer();
      if (!posBuffer) {
        this.markGlobalMode('fallback-2d');
        return false;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );

      this.glCanvas = canvas;
      this.gl = gl;
      this.program = program;
      this.posBuffer = posBuffer;
      this.uniforms = {
        resolution: gl.getUniformLocation(program, 'uResolution'),
        time: gl.getUniformLocation(program, 'uTime'),
        intensity: gl.getUniformLocation(program, 'uIntensity'),
        parallax: gl.getUniformLocation(program, 'uParallax'),
        warmMix: gl.getUniformLocation(program, 'uWarmMix'),
      };
      this.glAvailable = true;
      this.markGlobalMode('webgl');
      return true;
    } catch {
      this.glAvailable = false;
      this.markGlobalMode('fallback-2d');
      return false;
    }
  }

  private markGlobalMode(mode: 'webgl' | 'fallback-2d'): void {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__WINTERGLOW_AURORA_MODE__ = mode;
    }
  }

  private compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  /**
   * 在 Layer 0 星空层与 Layer 1 锐利远山层之间渲染连续无接缝的体积北极光幕帘
   */
  public render(
    ctx: CanvasRenderingContext2D,
    viewWidth: number,
    viewHeight: number,
    timeSec: number,
    cfg: SceneAuroraConfig,
    userIntensity: number,
    parallaxX: number,
    parallaxY: number
  ): void {
    const alphaMaster = Math.min(1, userIntensity * cfg.opacity);
    if (alphaMaster <= 0.02 || viewWidth < 32 || viewHeight < 32) return;

    const skyHeight = Math.round(viewHeight * Math.max(0.42, Math.min(0.62, cfg.maxHeightRatio + 0.10)));
    // 根据场景第三色判断暖色温场景（如暮金雪原）以微调极光色阶和谐度
    const warmMix = cfg.colors[2].includes('255, 208') ? 0.65 : cfg.colors[2].includes('255, 194') ? 0.22 : 0.0;

    if (this.ensureWebGL() && this.gl && this.glCanvas && this.program && this.uniforms && this.posBuffer) {
      this.renderWebGL(ctx, viewWidth, skyHeight, timeSec, alphaMaster, parallaxX, parallaxY, warmMix);
    } else {
      this.renderSoftBlurFallback(ctx, viewWidth, skyHeight, timeSec, cfg, alphaMaster, parallaxX, parallaxY);
    }
  }

  private renderWebGL(
    ctx: CanvasRenderingContext2D,
    viewWidth: number,
    skyHeight: number,
    timeSec: number,
    intensity: number,
    parallaxX: number,
    parallaxY: number,
    warmMix: number
  ): void {
    const gl = this.gl!;
    const canvas = this.glCanvas!;

    // 约 0.42× 屏幕宽度的高性价比离屏分辨率（平滑双线性放大后如体积发光气体般丝滑！）
    const targetW = Math.max(240, Math.min(640, Math.round(viewWidth * 0.42)));
    const targetH = Math.max(110, Math.min(280, Math.round(skyHeight * 0.46)));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    gl.viewport(0, 0, targetW, targetH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    const posLoc = gl.getAttribLocation(this.program!, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    gl.uniform2f(this.uniforms!.resolution, targetW, targetH);
    gl.uniform1f(this.uniforms!.time, timeSec);
    gl.uniform1f(this.uniforms!.intensity, intensity);
    gl.uniform2f(
      this.uniforms!.parallax,
      parallaxX / Math.max(1, viewWidth),
      parallaxY / Math.max(1, skyHeight)
    );
    gl.uniform1f(this.uniforms!.warmMix, warmMix);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 通过 screen 混合模式平滑双线性放大合成到主画布（零锯齿、零接缝！）
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(canvas, 0, 0, viewWidth, skyHeight);
    ctx.restore();
  }

  /**
   * 无 WebGL 环境安全降级路径：
   * 低分辨率离屏 Canvas（260×110）+ 多层大半径径向柔光团 + 高斯模糊（blur 12px）双线性放大合成，
   * 绝不回退到切片四边形，确保在任何环境都 100% 零网格线、零硬边！
   */
  private renderSoftBlurFallback(
    ctx: CanvasRenderingContext2D,
    viewWidth: number,
    skyHeight: number,
    timeSec: number,
    cfg: SceneAuroraConfig,
    intensity: number,
    parallaxX: number,
    parallaxY: number
  ): void {
    if (typeof document === 'undefined') return;
    const fw = 260;
    const fh = 110;
    if (!this.fallbackCanvas) {
      this.fallbackCanvas = document.createElement('canvas');
      this.fallbackCanvas.width = fw;
      this.fallbackCanvas.height = fh;
    }
    const fctx = this.fallbackCanvas.getContext('2d');
    if (!fctx) return;

    fctx.clearRect(0, 0, fw, fh);
    fctx.save();
    if ('filter' in fctx) {
      fctx.filter = 'blur(12px)';
    }
    fctx.globalCompositeOperation = 'lighter';

    const pxNorm = (parallaxX / Math.max(1, viewWidth)) * 18;
    const pyNorm = (parallaxY / Math.max(1, skyHeight)) * 8;

    // 2 道斜向柔雾极光云团带（大半径柔和重叠，彻底无接缝）
    const blobs = 14;
    for (let i = 0; i < blobs; i++) {
      const u = (i + 0.5) / blobs;
      const bx = u * fw + Math.sin(timeSec * 0.25 + i * 0.9) * 14 + pxNorm;
      const by =
        fh * (0.64 - u * 0.14) +
        Math.sin(u * Math.PI * 2.4 + timeSec * 0.32) * 14 +
        pyNorm;
      const edgeFade = Math.sin(u * Math.PI);
      const breathe = 0.55 + 0.45 * Math.sin(timeSec * 0.65 + i * 1.3);
      const a = intensity * edgeFade * breathe * 0.34;
      if (a <= 0.01) continue;

      const rx = 28 + (i % 3) * 10;
      const ry = 36 + (i % 4) * 8;

      fctx.save();
      fctx.translate(bx, by);
      fctx.scale(1, ry / rx);
      const g = fctx.createRadialGradient(0, rx * 0.25, 2, 0, -rx * 0.2, rx);
      g.addColorStop(0.0, `rgba(62, 248, 178, ${a.toFixed(3)})`);
      g.addColorStop(0.42, `rgba(38, 206, 232, ${(a * 0.65).toFixed(3)})`);
      g.addColorStop(0.75, `rgba(148, 98, 245, ${(a * 0.30).toFixed(3)})`);
      g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(0, 0, rx, 0, Math.PI * 2);
      fctx.fill();
      fctx.restore();
    }
    fctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(this.fallbackCanvas, 0, 0, viewWidth, skyHeight);
    ctx.restore();
    void cfg;
  }
}
