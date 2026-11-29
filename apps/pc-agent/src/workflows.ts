// ComfyUI workflows the server may ask for (API-format exports from tools/artgen, bundled as JSON) and the map of
// which node input takes each value.
import kleinEditGraph from '../workflows/klein-edit.json';
import kleinEditMap from '../workflows/klein-edit.map.json';
import wanI2vGraph from '../workflows/wan-i2v.json';
import wanI2vMap from '../workflows/wan-i2v.map.json';
import { JobError, isRecord } from './http';

export const WORKFLOW_NAMES = ['klein-edit', 'wan-i2v'] as const;
export type WorkflowName = (typeof WORKFLOW_NAMES)[number];

/** API-format graph: node id → { class_type, inputs }. */
export type WorkflowGraph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

const SOURCES: Record<WorkflowName, { graph: unknown; map: unknown }> = {
  'klein-edit': { graph: kleinEditGraph, map: kleinEditMap },
  'wan-i2v': { graph: wanI2vGraph, map: wanI2vMap },
};

export interface WorkflowValues {
  prompt: string;
  negative?: string | null;
  seed: number;
  width: number;
  height: number;
  frames?: number | null;
  /** Name ComfyUI gave the uploaded input image. */
  ref: string;
}

export function isWorkflowName(value: unknown): value is WorkflowName {
  return typeof value === 'string' && (WORKFLOW_NAMES as readonly string[]).includes(value);
}

/** Whether the workflow saves a video (the map's `"video": true`). */
export function isVideoWorkflow(name: WorkflowName): boolean {
  const map = SOURCES[name].map;
  return isRecord(map) && map.video === true;
}

function toGraph(value: unknown): WorkflowGraph {
  if (!isRecord(value)) throw new JobError('workflow file is not an object');
  const graph: WorkflowGraph = {};
  for (const [id, node] of Object.entries(value)) {
    if (!isRecord(node) || typeof node.class_type !== 'string' || !isRecord(node.inputs)) {
      throw new JobError(`workflow node ${id} is malformed`);
    }
    graph[id] = { class_type: node.class_type, inputs: { ...node.inputs } };
  }
  return graph;
}

function targetsOf(map: Record<string, unknown>, key: string): string[] {
  const entry = map[key];
  if (typeof entry === 'string') return [entry];
  if (Array.isArray(entry)) return entry.filter((t): t is string => typeof t === 'string');
  return [];
}

/** A fresh copy of the workflow with the job's values filled in, like tools/artgen `build`. */
export function buildWorkflow(name: WorkflowName, values: WorkflowValues): WorkflowGraph {
  const source = SOURCES[name];
  const graph = toGraph(source.graph);
  if (!isRecord(source.map)) throw new JobError(`workflow map of ${name} is not an object`);
  const map = source.map;
  const fill: Record<string, string | number | null | undefined> = {
    prompt: values.prompt,
    negative: values.negative,
    seed: values.seed,
    width: values.width,
    height: values.height,
    frames: values.frames,
    ref: values.ref,
  };
  if (targetsOf(map, 'ref').length === 0) throw new JobError(`workflow ${name} takes no input image`);
  if (values.frames != null && targetsOf(map, 'frames').length === 0) throw new JobError(`workflow ${name} takes no frames`);
  for (const [key, value] of Object.entries(fill)) {
    if (value === null || value === undefined) continue;
    for (const target of targetsOf(map, key)) {
      const dot = target.indexOf('.');
      const node = graph[target.slice(0, dot)];
      if (dot <= 0 || !node) throw new JobError(`workflow map of ${name} points at missing node ${target}`);
      node.inputs[target.slice(dot + 1)] = value;
    }
  }
  return graph;
}
