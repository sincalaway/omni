from __future__ import annotations

import asyncio
import io
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

from qoder_agent_sdk import AssistantMessage, ResultMessage, TextBlock

import agent
import branding


class BrandingTests(unittest.TestCase):
    def test_banner_contains_brand(self) -> None:
        stderr = io.StringIO()
        branding.print_banner(stderr)
        self.assertIn("OMNI AGENT", stderr.getvalue())

    def test_console_is_configured_for_utf8(self) -> None:
        stdout_buffer = io.BytesIO()
        stderr_buffer = io.BytesIO()
        stdout = io.TextIOWrapper(stdout_buffer, encoding="ascii")
        stderr = io.TextIOWrapper(stderr_buffer, encoding="ascii")
        with (
            patch.object(branding.sys, "stdout", stdout),
            patch.object(branding.sys, "stderr", stderr),
        ):
            branding.configure_console()
            stdout.write("中文")
            stdout.flush()
        self.assertEqual(stdout_buffer.getvalue(), "中文".encode("utf-8"))

    def test_logo_assets_exist(self) -> None:
        assets = Path(__file__).with_name("assets")
        self.assertTrue((assets / "omni-agent.ico").is_file())
        for name in (
            "omni-agent-icon.png",
            "omni-agent-wordmark.png",
            "omni-agent-horizontal.png",
            "omni-agent-stacked.png",
            "omni-agent-alternative.png",
        ):
            self.assertTrue((assets / "logos" / name).is_file())

    def test_frozen_app_uses_executable_directory(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            executable = Path(directory) / "OMNI-Agent.exe"
            with (
                patch.object(agent.sys, "frozen", True, create=True),
                patch.object(agent.sys, "executable", str(executable)),
            ):
                self.assertEqual(agent._application_dir(), Path(directory))


class ToolGuardTests(unittest.IsolatedAsyncioTestCase):
    def hook_input(self, tool_name: str, tool_input: dict) -> dict:
        return {
            "session_id": "test-session",
            "transcript_path": "",
            "cwd": str(Path.cwd()),
            "agent_id": "test-agent",
            "agent_type": "project_analyst",
            "hook_event_name": "PreToolUse",
            "tool_name": tool_name,
            "tool_input": tool_input,
            "tool_use_id": "test-tool-use",
        }

    async def test_blocks_sensitive_file(self) -> None:
        result = await agent.guard_tool(
            self.hook_input("Read", {"file_path": ".env"}),
            "test-tool-use",
            {},
        )
        self.assertEqual(result["hookSpecificOutput"]["permissionDecision"], "deny")

    async def test_blocks_sensitive_glob(self) -> None:
        result = await agent.guard_tool(
            self.hook_input("Glob", {"pattern": "**/*.pem"}),
            "test-tool-use",
            {},
        )
        self.assertEqual(result["hookSpecificOutput"]["permissionDecision"], "deny")

    async def test_allows_source_file(self) -> None:
        result = await agent.guard_tool(
            self.hook_input("Read", {"file_path": "src/main.py"}),
            "test-tool-use",
            {},
        )
        self.assertEqual(result, {})

    async def test_blocks_non_read_tool(self) -> None:
        result = await agent.guard_tool(
            self.hook_input("Bash", {"command": "dir"}),
            "test-tool-use",
            {},
        )
        self.assertEqual(result["hookSpecificOutput"]["permissionDecision"], "deny")


class AgentTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.env_patch = patch.dict(
            os.environ,
            {"QODER_PERSONAL_ACCESS_TOKEN": "test-token"},
        )
        self.env_patch.start()
        self.addCleanup(self.env_patch.stop)

    def test_options_are_read_only(self) -> None:
        options = agent.build_options(Path.cwd(), 5, None)
        self.assertEqual(options.tools, ["Read", "Glob", "Grep"])
        self.assertEqual(options.allowed_tools, ["Read", "Glob", "Grep"])
        self.assertEqual(options.permission_mode, "dontAsk")
        self.assertEqual(options.agent, "project_analyst")

    async def test_success_stream(self) -> None:
        async def fake_query(*, prompt: str, options: agent.QoderAgentOptions):
            yield AssistantMessage(
                content=[TextBlock(text="分析完成。")],
                model="test-model",
            )
            yield ResultMessage(
                subtype="success",
                duration_ms=1,
                duration_api_ms=1,
                is_error=False,
                num_turns=1,
                session_id="test-session",
                total_credits=0.25,
            )

        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch("agent.query", fake_query), redirect_stdout(stdout), redirect_stderr(stderr):
            exit_code = await agent.run_agent("分析项目", cwd=Path.cwd(), max_turns=5, model=None)

        self.assertEqual(exit_code, 0)
        self.assertIn("分析完成", stdout.getvalue())
        self.assertIn("0.2500", stderr.getvalue())

    async def test_error_result(self) -> None:
        async def fake_query(*, prompt: str, options: agent.QoderAgentOptions):
            yield ResultMessage(
                subtype="error_during_execution",
                duration_ms=1,
                duration_api_ms=1,
                is_error=True,
                num_turns=1,
                session_id="test-session",
                errors=["测试失败"],
            )

        stderr = io.StringIO()
        with patch("agent.query", fake_query), redirect_stderr(stderr):
            exit_code = await agent.run_agent("分析项目", cwd=Path.cwd(), max_turns=5, model=None)

        self.assertEqual(exit_code, 1)
        self.assertIn("测试失败", stderr.getvalue())

    async def test_auth_expiry_stops_waiting_for_stream(self) -> None:
        cleaned_up = False

        async def fake_query(*, prompt: str, options: agent.QoderAgentOptions):
            nonlocal cleaned_up
            try:
                options.on_auth_expired()
                await asyncio.Future()
                yield AssistantMessage(content=[], model="test-model")
            finally:
                cleaned_up = True

        stderr = io.StringIO()
        with patch("agent.query", fake_query), redirect_stderr(stderr):
            exit_code = await asyncio.wait_for(
                agent.run_agent("分析项目", cwd=Path.cwd(), max_turns=5, model=None),
                timeout=2,
            )

        self.assertEqual(exit_code, 1)
        self.assertTrue(cleaned_up)
        self.assertIn("认证已过期", stderr.getvalue())

    def test_missing_token_is_reported(self) -> None:
        stderr = io.StringIO()
        with patch.dict(os.environ, {}, clear=True), patch("agent.load_dotenv"), redirect_stderr(stderr):
            exit_code = agent.main(["分析项目"])
        self.assertEqual(exit_code, 2)
        self.assertIn("缺少认证", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
