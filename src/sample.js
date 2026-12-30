// A made up document and signature to try the app with.
import { samplePdf } from './pdf-output.js';
import { encode } from './render.js';
import { el } from './state.js';

export async function sampleFiles() {
  const canvas = el('canvas', { width: 1200, height: 620 }), g = canvas.getContext('2d'), paper = g.createLinearGradient(0, 0, 1200, 620);
  paper.addColorStop(0, '#f4f1ea');
  paper.addColorStop(1, '#bdb8ae');
  g.fillStyle = paper;
  g.fillRect(0, 0, 1200, 620);
  g.strokeStyle = '#1d2f86';
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 9;
  g.stroke(new Path2D('M215 400c55-150 118-250 134-212 22 46-76 214-48 226 32 12 74-134 102-130 22 4-28 108 2 114 32 6 60-96 88-92 22 4-16 78 12 80 48 2 64-148 102-138 26 12-42 124-6 130 32 6 54-46 82-50 22 0-4 46 24 46 40 0 62-66 104-62 30 6 4 44 60 38 44-4 92-30 148-54'));
  g.lineWidth = 6;
  g.stroke(new Path2D('M330 470c160-34 380-46 590-40'));
  return {
    signature: new File([await encode(canvas, 'image/jpeg')], 'signature.jpg', { type: 'image/jpeg' }),
    document: new File([await samplePdf()], 'Sample agreement.pdf', { type: 'application/pdf' }),
  };
}
