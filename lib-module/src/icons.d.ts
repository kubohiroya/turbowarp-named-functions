/** Small pictures beside the words for a use and a scope. The words stay, so the pictures are hidden from screen readers. */
export type IconName = 'general' | 'event' | 'all' | 'sprite' | 'stage' | 'missing';
export declare function drawIcon(document: Document, name: IconName): SVGSVGElement;
