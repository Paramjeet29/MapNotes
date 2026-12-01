declare module "polylabel" {
  /** The point inside a polygon farthest from its edges (rings: outer first, then holes). */
  export default function polylabel(
    polygon: number[][][],
    precision?: number,
    debug?: boolean,
  ): [number, number] & { distance: number };
}
