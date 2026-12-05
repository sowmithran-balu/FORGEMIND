import type { TopMenuSpec } from '../commands/MenuManager';
import { buildFileMenu, type FileMenuDeps } from './FileMenu';
import { buildEditMenu } from './EditMenu';
import { buildSelectionMenu } from './SelectionMenu';
import { buildViewMenu, type ViewMenuDeps } from './ViewMenu';
import { buildGoMenu, type GoMenuDeps } from './GoMenu';
import { buildRunMenu } from './RunMenu';
import { buildTerminalMenu } from './TerminalMenu';
import { buildHelpMenu } from './HelpMenu';

export function buildAllMenus(deps: FileMenuDeps & ViewMenuDeps & { goDeps?: GoMenuDeps }): TopMenuSpec[] {
  return [
    buildFileMenu(deps),
    buildEditMenu(),
    buildSelectionMenu(),
    buildViewMenu(deps),
    buildGoMenu(deps.goDeps),
    buildRunMenu(),
    buildTerminalMenu(),
    buildHelpMenu(),
  ];
}
