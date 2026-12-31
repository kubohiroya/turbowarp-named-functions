import { type IconName } from './icons.js';
export interface MenuItem {
    text: string;
    value: string;
    icon?: IconName | undefined;
}
/** The items of one owner. */
export interface MenuGroup {
    text: string;
    icon: IconName;
    items: MenuItem[];
}
/** Gives the groups for a menu, or undefined for a menu that is not this extension's. */
export type ReadGroups = (opcode: string, field: string) => MenuGroup[] | undefined;
/**
 * Opens the menus that hold definitions by owner: the owners on one side, and beside them what the chosen one
 * defines. The menu itself, what it saves and what it shows stay those of ScratchBlocks, so a project is the same in an
 * editor without this. Returns how to undo it, or undefined where ScratchBlocks does not have what this needs.
 */
export declare function installCascadingMenus(blockly: unknown, read: ReadGroups): (() => void) | undefined;
