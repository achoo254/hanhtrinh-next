import { describe, expect, it } from 'vitest';
import { buildWorkflow, isVideoWorkflow } from './workflows';

describe('buildWorkflow', () => {
  it('fills the negative prompt only when the job has one, and leaves the bundled graph untouched', () => {
    const values = { prompt: 'p', seed: 1, width: 480, height: 832, frames: 81, ref: 'in.png' };
    const withNegative = buildWorkflow('wan-i2v', { ...values, negative: 'blurry' });
    const without = buildWorkflow('wan-i2v', values);
    expect(withNegative['10']?.inputs.text).toBe('blurry');
    expect(without['10']?.inputs.text).not.toBe('blurry');
    expect(without['12']?.inputs).toMatchObject({ width: 480, height: 832, length: 81 });
  });

  it('gives both segments of a clip the same size, length and seed', () => {
    const graph = buildWorkflow('wan-i2v', { prompt: 'p', seed: 7, width: 1152, height: 720, frames: 81, ref: 'in.png' });
    for (const id of ['12', '19']) expect(graph[id]?.inputs).toMatchObject({ width: 1152, height: 720, length: 81 });
    expect(graph['13']?.inputs.noise_seed).toBe(7);
    expect(graph['20']?.inputs.noise_seed).toBe(7);
  });

  it('refuses frames for the image workflow and knows which workflow saves video', () => {
    expect(() => buildWorkflow('klein-edit', { prompt: 'p', seed: 1, width: 8, height: 8, frames: 5, ref: 'r' })).toThrow('takes no frames');
    expect(isVideoWorkflow('wan-i2v')).toBe(true);
    expect(isVideoWorkflow('klein-edit')).toBe(false);
  });
});
