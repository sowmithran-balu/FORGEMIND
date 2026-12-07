export { TerminalPanel } from '../../../../../src/components/workbench/TerminalPanel';
export { terminalService, type WorkspaceTaskSpec } from '../../../../../src/core/services/TerminalService';
export {
  ORDERED_TERMINAL_ACTION_SPECS,
  TERMINAL_ACTION_SPECS,
  getRunnerCommandForFile,
  isTerminalActionEnabled,
  runTerminalAction,
  type TerminalActionDeps,
  type TerminalActionId,
  type TerminalActionSpec,
} from '../../../../../src/renderer/commands/terminalActions';
