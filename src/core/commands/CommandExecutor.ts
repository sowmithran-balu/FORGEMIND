import { evaluateWhenClause, type CommandExecutionContext } from './CommandContext';
import type { CommandRegistry } from './CommandRegistry';

export interface CommandRunResult {
  executed: boolean;
  commandId: string;
  reason?: string;
}

export class CommandExecutor {
  constructor(private readonly registry: CommandRegistry) {}

  isVisible(commandId: string, ctx: CommandExecutionContext): boolean {
    const cmd = this.registry.get(commandId);
    if (!cmd) return false;
    return cmd.visible ? cmd.visible(ctx) : true;
  }

  isEnabled(commandId: string, ctx: CommandExecutionContext): boolean {
    const cmd = this.registry.get(commandId);
    if (!cmd) return false;
    if (cmd.visible && !cmd.visible(ctx)) return false;
    if (cmd.whenExpr && !evaluateWhenClause(cmd.whenExpr, ctx)) return false;
    return cmd.when ? cmd.when(ctx) : true;
  }

  async execute(
    commandId: string,
    ctx: CommandExecutionContext,
    args?: Record<string, unknown>
  ): Promise<CommandRunResult> {
    const cmd = this.registry.get(commandId);
    if (!cmd) {
      return { executed: false, commandId, reason: `Unknown command: ${commandId}` };
    }
    if (cmd.visible && !cmd.visible(ctx)) {
      return { executed: false, commandId, reason: `Command ${commandId} is not visible in current context.` };
    }
    if ((cmd.whenExpr && !evaluateWhenClause(cmd.whenExpr, ctx)) || (cmd.when && !cmd.when(ctx))) {
      return { executed: false, commandId, reason: `Command ${commandId} is disabled in current context.` };
    }
    await cmd.execute(ctx, args);
    this.registry.recordRecent(commandId);
    return { executed: true, commandId };
  }
}
