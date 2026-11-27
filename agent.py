from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path, PurePosixPath
from typing import Any, Callable

from branding import configure_console, print_banner
from dotenv import load_dotenv
from qoder_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    HookContext,
    HookMatcher,
    PreToolUseHookInput,
    QoderAgentOptions,
    QoderSDKError,
    ResultMessage,
    TextBlock,
    ToolUseBlock,
    access_token_from_env,
    query,
)

READ_ONLY_TOOLS = ["Read", "Glob", "Grep"]
SENSITIVE_DIRECTORIES = {
    ".git",
    ".qoder",
    ".ssh",
    ".aws",
    ".venv",
    "node_modules",
    "__pycache__",
}
SENSITIVE_FILENAMES = {
    "credentials",
    "credentials.json",
    "service-account.json",
    "id_rsa",
    "id_ed25519",
    ".npmrc",
    ".pypirc",
}
SENSITIVE_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".jks", ".keystore")

SYSTEM_PROMPT = """你是项目分析 Agent，负责阅读代码并给出有证据的结论。

规则：
- 只能使用 Read、Glob、Grep 读取当前工作目录，不得修改文件或执行命令。
- 不得读取 .env、密钥、凭证、.git、虚拟环境或依赖目录。
- 先用 Glob/Grep 定位，再用 Read 查看必要片段。
- 结论必须引用具体文件路径；能确定时给出大致行号。
- 区分事实、推断和建议；信息不足时明确说明。
- 使用用户的语言，回答简洁、可操作。"""


def _is_sensitive_path(value: str) -> bool:
    normalized = value.replace("\\", "/").lower()
    parts = PurePosixPath(normalized).parts
    if not parts:
        return False

    name = parts[-1]
    return (
        name.startswith(".env")
        or name in SENSITIVE_FILENAMES
        or name.startswith(("credentials", "service-account", "secret"))
        or name.endswith(SENSITIVE_SUFFIXES)
        or any(part in SENSITIVE_DIRECTORIES for part in parts)
    )


async def guard_tool(
    hook_input: PreToolUseHookInput,
    _tool_use_id: str | None,
    _context: HookContext,
) -> dict[str, Any]:
    tool_name = hook_input["tool_name"]
    tool_input = hook_input["tool_input"]

    if tool_name not in READ_ONLY_TOOLS:
        return {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": "此 Agent 只允许只读检索工具。",
            }
        }

    path_keys = {
        "Read": ("file_path", "path"),
        "Glob": ("pattern", "path"),
        "Grep": ("path", "glob"),
    }[tool_name]
    for key in path_keys:
        value = tool_input.get(key)
        if isinstance(value, str) and _is_sensitive_path(value):
            return {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": f"已阻止访问敏感路径：{value}",
                }
            }

    return {}


def auth_expired() -> None:
    print("认证已过期，请更新 QODER_PERSONAL_ACCESS_TOKEN 后重试。", file=sys.stderr)


def _application_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).parent


def build_options(
    cwd: Path,
    max_turns: int,
    model: str | None,
    on_auth_expired: Callable[[], None] | None = None,
) -> QoderAgentOptions:
    return QoderAgentOptions(
        auth=access_token_from_env(),
        cwd=cwd,
        tools=list(READ_ONLY_TOOLS),
        allowed_tools=list(READ_ONLY_TOOLS),
        permission_mode="dontAsk",
        max_turns=max_turns,
        model=model,
        skills=[],
        setting_sources=[],
        agents={
            "project_analyst": AgentDefinition(
                description="只读分析项目结构、代码实现和潜在问题。",
                prompt=SYSTEM_PROMPT,
                tools=list(READ_ONLY_TOOLS),
                permissionMode="dontAsk",
            )
        },
        agent="project_analyst",
        hooks={"PreToolUse": [HookMatcher(hooks=[guard_tool])]},
        on_auth_expired=on_auth_expired or auth_expired,
    )


async def run_agent(
    prompt: str,
    *,
    cwd: Path,
    max_turns: int,
    model: str | None,
) -> int:
    runner_task = asyncio.current_task()
    auth_failed = False

    def handle_auth_expired() -> None:
        nonlocal auth_failed
        auth_failed = True
        auth_expired()
        if runner_task is not None:
            runner_task.cancel()

    options = build_options(
        cwd,
        max_turns,
        model,
        on_auth_expired=handle_auth_expired,
    )
    saw_text = False

    try:
        async for message in query(prompt=prompt, options=options):
            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock):
                        print(block.text, end="", flush=True)
                        saw_text = True
                    elif isinstance(block, ToolUseBlock):
                        print(f"\n[工具] {block.name}", file=sys.stderr, flush=True)
            elif isinstance(message, ResultMessage):
                if saw_text:
                    print(flush=True)

                if message.is_error:
                    details = message.errors or (
                        [message.result] if message.result else [f"结束状态：{message.subtype}"]
                    )
                    for detail in details:
                        print(f"错误：{detail}", file=sys.stderr)
                    return 1

                if not saw_text and message.result:
                    print(message.result, flush=True)
                if message.total_credits is not None:
                    print(
                        f"[用量] 会话 Credits：{message.total_credits:.4f}",
                        file=sys.stderr,
                    )
                return 0
    except asyncio.CancelledError:
        if auth_failed:
            return 1
        raise
    except QoderSDKError as exc:
        if saw_text:
            print(flush=True)
        print(f"Agent 运行失败：{exc}", file=sys.stderr)
        return 1

    print("Agent 消息流意外结束，未收到最终结果。", file=sys.stderr)
    return 1


def main(argv: list[str] | None = None) -> int:
    configure_console()
    parser = argparse.ArgumentParser(
        prog="OMNI AGENT",
        description="OMNI AGENT · 使用 Qoder Agent SDK 运行只读项目分析 Agent。",
    )
    parser.add_argument("prompt", nargs="+", help="要交给 Agent 的任务")
    parser.add_argument("--cwd", default=".", help="Agent 的工作目录，默认当前目录")
    parser.add_argument("--model", help="可选模型 ID，默认使用账号可用配置")
    parser.add_argument("--max-turns", type=int, default=12, help="最大对话轮次，默认 12")
    args = parser.parse_args(argv)

    prompt = " ".join(args.prompt).strip()
    if not prompt:
        parser.error("任务内容不能为空")
    if not 1 <= args.max_turns <= 50:
        parser.error("--max-turns 必须在 1 到 50 之间")

    cwd = Path(args.cwd).expanduser().resolve()
    if not cwd.is_dir():
        parser.error(f"工作目录不存在：{cwd}")

    print_banner()
    load_dotenv(_application_dir() / ".env", override=False)
    if not os.getenv("QODER_PERSONAL_ACCESS_TOKEN", "").strip():
        print(
            "缺少认证：请复制 .env.example 为 .env，并设置 "
            "QODER_PERSONAL_ACCESS_TOKEN。",
            file=sys.stderr,
        )
        return 2

    try:
        return asyncio.run(run_agent(prompt, cwd=cwd, max_turns=args.max_turns, model=args.model))
    except KeyboardInterrupt:
        print("\n已中断。", file=sys.stderr)
        return 130
    except BrokenPipeError:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
