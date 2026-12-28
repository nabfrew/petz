// The faithful version computes sines and arc tangents to the last bit of the original's processor. That
// exactness is not kept here; these are the same functions with
// JavaScript's own numbers. What the faithful version keeps as an "extended" number is a plain one here.
export const toDouble = (x: number): number => x;
export const fsin = Math.sin;
export const fcos = Math.cos;
export const fpatan = Math.atan2;
export const mul = (x: number, v: number): number => x * v;
export const add = (x: number, v: number): number => x + v;
export const sinMul = (a: number, v: number): number => Math.sin(a) * v;
export const cosMul = (a: number, v: number): number => Math.cos(a) * v;
export const sin = Math.sin;
export const cos = Math.cos;
export const atan2 = Math.atan2;
