import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError

from flask import Flask

import coach


FAKE_KEY = "fixture-secret-do-not-use"


class FixtureKeys:
    available = True

    def __init__(self):
        self.saved = {}

    def has(self, provider):
        return provider in self.saved

    def read(self, provider):
        if provider not in self.saved:
            raise coach.CoachError("missing_key", "请先配置该服务的 API 密钥。")
        return self.saved[provider]

    def write(self, provider, key):
        if key is None:
            self.saved.pop(provider, None)
        else:
            self.saved[provider] = key


class CoachRoutes(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.keys = FixtureKeys()
        app = Flask(__name__)
        app.testing = True
        with patch.object(coach, "LocalKeys", return_value=self.keys):
            coach.register(app, object(), Path(temporary.name))
        self.client = app.test_client()

    def post(self, endpoint, payload):
        return self.client.post(coach.PREFIX + "/" + endpoint, json=payload)

    def prepare(self, **fields):
        return self.post(
            "prepare",
            {"provider": "openai", "mode": "coach", "text": "已知题意", **fields},
        )

    def test_api_status_and_credentials_are_local(self):
        with patch.object(coach, "_cli_status", return_value=(None, False, "测试")):
            response = self.client.get(coach.PREFIX + "/status")
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        providers = {
            provider["id"]: provider for provider in response.json["providers"]
        }
        self.assertFalse(providers["openai"]["configured"])
        self.assertEqual(self.prepare().json["code"], "missing_key")
        response = self.post("credentials", {"provider": "openai", "api_key": FAKE_KEY})
        self.assertEqual(
            response.json, {"ok": True, "provider": "openai", "configured": True}
        )
        self.assertNotIn(FAKE_KEY, response.get_data(as_text=True))
        bad = self.post(
            "credentials", {"provider": "openai", "api_key": "test-key-here\r\nheader"}
        )
        self.assertEqual(bad.status_code, 400)
        preview = self.prepare(text=" my text " + FAKE_KEY)
        self.assertEqual(preview.json["code"], "secret_in_text")
        self.assertNotIn(FAKE_KEY, preview.get_data(as_text=True))

    def test_confirmed_selection_is_exact_and_single_use(self):
        self.keys.saved["openai"] = FAKE_KEY
        selected = "  用户思路\r\n保留末尾空格 "
        with patch.object(coach, "_model_response", return_value="下一步") as provider:
            preview = self.prepare(text=selected, model="gpt-test")
            token = preview.json["token"]
            self.assertEqual(preview.json["text"], selected)
            self.assertFalse(provider.called)
            for payload in [
                {"token": token, "confirm": False},
                {"token": token, "confirm": 1},
                {"token": token, "confirm": True, "text": "替换"},
            ]:
                self.assertEqual(self.post("run", payload).status_code, 400)
            self.assertFalse(provider.called)
            response = self.post("run", {"token": token, "confirm": True})
            self.assertEqual(response.json["text"], "下一步")
            self.assertEqual(
                provider.call_args.args[0:3], ("openai", "gpt-test", FAKE_KEY)
            )
            self.assertEqual(provider.call_args.args[4], selected)
            self.assertEqual(
                self.post("run", {"token": token, "confirm": True}).status_code, 409
            )
            provider.assert_called_once()

    def test_expiry_and_credential_removal_cancel_preview(self):
        self.keys.saved["openai"] = FAKE_KEY
        with patch.object(coach.time, "monotonic", return_value=2):
            expired = self.prepare().json["token"]
        with patch.object(coach.time, "monotonic", return_value=2 + coach.PREVIEW_TTL):
            self.assertEqual(
                self.post("run", {"token": expired, "confirm": True}).status_code, 409
            )
        token = self.prepare().json["token"]
        self.assertFalse(
            self.post("credentials", {"provider": "openai", "api_key": None}).json[
                "configured"
            ]
        )
        self.assertEqual(
            self.post("run", {"token": token, "confirm": True}).status_code, 409
        )

    def test_input_validation_and_luogu_metadata(self):
        self.keys.saved["openai"] = FAKE_KEY
        self.assertEqual(
            self.prepare(model="--dangerous").json["code"], "invalid_model"
        )
        self.assertEqual(self.prepare(text="\ud800").json["code"], "invalid_text")
        self.assertEqual(
            self.prepare(text="题" * (coach.MAX_TEXT + 1)).status_code, 413
        )
        self.assertEqual(self.prepare(provider=[]).status_code, 400)
        self.assertEqual(self.prepare(mode=[]).status_code, 400)
        for mode in ("review", "draft"):
            token = self.prepare(mode=mode).json["token"]
            with patch.object(
                coach, "_model_response", return_value="示例"
            ) as provider:
                result = self.post("run", {"token": token, "confirm": True})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json["references"], coach.LUOGU_RULES)
            self.assertIn("AI", result.json["notice"])
            self.assertIn(coach.PROMPTS[mode], provider.call_args.args[3])

    def test_difficulty_uses_openai_after_confirmation(self):
        self.keys.saved["openai"] = FAKE_KEY
        self.keys.saved["gemini"] = FAKE_KEY
        self.assertIn("token", self.prepare(provider="gemini", mode="difficulty").json)
        self.assertEqual(
            self.prepare(mode="difficulty", text="  ").json["code"], "invalid_text"
        )
        inputs = [
            "题面\n给出一个长度为 n 的序列。",
            "题面\n求和。\n\n题解\n顺序遍历。 ",
        ]
        answer = "AI 难度估计 1–2 / 10，高置信度。"
        for selected in inputs:
            with self.subTest(selected=selected):
                reply = {"choices": [{"message": {"content": answer}}]}
                with patch.object(coach, "_http_json", return_value=reply) as http:
                    preview = self.prepare(mode="difficulty", text=selected)
                    self.assertEqual(preview.json["text"], selected)
                    token = preview.json["token"]
                    self.assertEqual(
                        self.post(
                            "run", {"token": token, "confirm": False}
                        ).status_code,
                        400,
                    )
                    http.assert_not_called()
                    result = self.post("run", {"token": token, "confirm": True})
                    self.assertEqual(
                        self.post("run", {"token": token, "confirm": True}).status_code,
                        409,
                    )
                    http.assert_called_once()
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json["text"], answer)
                self.assertEqual(
                    result.json["notice"], coach.OUTPUT_NOTICE["difficulty"]
                )
                self.assertNotIn("references", result.json)
                url, headers, payload = http.call_args.args
                self.assertEqual(url, "https://api.openai.com/v1/chat/completions")
                self.assertEqual(headers, {"Authorization": "Bearer " + FAKE_KEY})
                self.assertIn(
                    coach.PROMPTS["difficulty"], payload["messages"][0]["content"]
                )
                self.assertEqual(
                    payload["messages"][1], {"role": "user", "content": selected}
                )
                self.assertFalse(payload["store"])

    def test_cli_selected_without_api_key(self):
        with patch.object(
            coach, "_cli_status", return_value=("codex.exe", True, "测试")
        ):
            with patch.object(
                coach, "_codex_response", return_value="本机"
            ) as dispatch:
                preview = self.prepare(provider="codex")
                self.assertEqual(preview.json["model"], "")
                dispatch.assert_not_called()
                result = self.post(
                    "run", {"token": preview.json["token"], "confirm": True}
                )
        self.assertEqual(result.json["text"], "本机")
        self.assertEqual(dispatch.call_args.args[-1], "已知题意")

    def test_confirmed_context_and_history_are_sent_once_with_the_selected_hint_scope(
        self,
    ):
        self.keys.saved["openai"] = FAKE_KEY
        history = [
            {"role": "user", "content": "先前的问题"},
            {"role": "assistant", "content": "已经确认的观察"},
        ]
        context = [{"kind": "statement", "text": "题面原稿\n保留空格 "}]
        with patch.object(coach, "_model_response", return_value="下一步") as provider:
            response = self.prepare(
                text="现在卡在边界", hint="nudge", history=history, context=context
            )
            self.assertEqual(response.json["history"], history)
            self.assertEqual(response.json["context"], context)
            self.assertEqual(response.json["hint"], "nudge")
            provider.assert_not_called()
            token = response.json["token"]
            result = self.post("run", {"token": token, "confirm": True})
            self.assertEqual(result.status_code, 200)
            _, _, _, prompt, selected, stored_history = provider.call_args.args
            self.assertIn(coach.HINT_LEVELS["nudge"], prompt)
            self.assertEqual(
                json.loads(selected),
                {"question": "现在卡在边界", "attachments": context},
            )
            self.assertEqual(stored_history, history)
            self.assertEqual(
                self.post("run", {"token": token, "confirm": True}).status_code, 409
            )

    def test_spoiler_boundary_and_validation_cover_all_transmitted_fields(self):
        self.keys.saved["openai"] = FAKE_KEY
        editorial = [{"kind": "editorial", "text": "题解"}]
        self.assertEqual(
            self.prepare(context=editorial).json["code"], "spoiler_context"
        )
        self.assertIn("token", self.prepare(context=editorial, hint="full").json)
        self.assertEqual(self.prepare(hint="unsupported").json["code"], "invalid_hint")
        self.assertEqual(
            self.prepare(history=[{"role": "assistant", "content": "乱序"}]).json[
                "code"
            ],
            "invalid_history",
        )
        history = [
            {"role": "user", "content": "已知"},
            {"role": "assistant", "content": FAKE_KEY},
        ]
        self.assertEqual(self.prepare(history=history).json["code"], "secret_in_text")
        self.assertEqual(
            self.prepare(context=[{"kind": "notes", "text": FAKE_KEY}]).json["code"],
            "secret_in_text",
        )
        long_context = [{"kind": "statement", "text": "字" * coach.MAX_TEXT}]
        self.assertEqual(self.prepare(context=long_context).status_code, 413)

    def test_personal_statement_route_returns_only_local_problem_material(self):
        atlas = SimpleNamespace(
            load_data=lambda: {
                "problems": [
                    {
                        "id": "p1",
                        "name": "本地题目",
                        "statement": "完整题面",
                        "editorial": "不得带出的题解",
                    },
                ]
            }
        )
        app = Flask(__name__)
        coach.register(app, atlas, ".")
        client = app.test_client()
        response = client.get("/api/atlas-coach/statement?id=p1")
        self.assertEqual(
            response.json, {"ok": True, "title": "本地题目", "text": "完整题面"}
        )
        self.assertEqual(
            client.get("/api/atlas-coach/statement?id=missing").status_code, 404
        )

    def test_personal_statement_can_match_the_cached_bank_by_judge_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "problem_bank.json").write_text(
                json.dumps(
                    {
                        "problems": [
                            {
                                "source": "Luogu",
                                "number": "P1001",
                                "statement": "完整缓存题面",
                                "editorial": "隐藏",
                            },
                            {
                                "source": "Codeforces",
                                "number": "P1001",
                                "statement": "其他平台",
                            },
                        ]
                    }
                ),
                encoding="utf-8",
            )
            atlas = SimpleNamespace(
                BASE_DIR=root,
                load_data=lambda: {
                    "problems": [
                        {
                            "id": "p1",
                            "name": "本地题目",
                            "url": "https://www.luogu.com.cn/problem/P1001",
                        },
                    ]
                },
            )
            identify = SimpleNamespace(key_from_url=lambda _: ("Luogu", "P1001"))
            with patch.dict(sys.modules, {"atlas_bank": identify}):
                result = coach._statement(atlas, "p1")
        self.assertEqual(result, {"title": "本地题目", "text": "完整缓存题面"})


class ProviderAdapters(unittest.TestCase):
    def test_gemini_reuses_a_configured_atlas_key_without_copying_it(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            local = root / ".atlas-local"
            local.mkdir()
            (local / "gemini.key").write_text(
                "bad\n" + FAKE_KEY + "\n", encoding="utf-8"
            )
            with patch.dict(os.environ, {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}):
                keys = coach.LocalKeys(root / "coach", root)
                self.assertTrue(keys.has("gemini"))
                self.assertFalse(keys.has_local("gemini"))
                self.assertEqual(keys.read("gemini"), FAKE_KEY)
                self.assertFalse(keys.has("openai"))
                self.assertFalse(keys.directory.exists())

    def test_gemini_history_maps_assistant_messages_to_the_model_role(self):
        history = [
            {"role": "user", "content": "第一问"},
            {"role": "assistant", "content": "首次回复"},
        ]
        response = {"candidates": [{"content": {"parts": [{"text": "续答"}]}}]}
        with patch.object(coach, "_http_json", return_value=response) as http:
            coach._model_response("gemini", "model", FAKE_KEY, "规则", "追问", history)
        self.assertEqual(
            http.call_args.args[2]["contents"],
            [
                {"role": "user", "parts": [{"text": "第一问"}]},
                {"role": "model", "parts": [{"text": "首次回复"}]},
                {"role": "user", "parts": [{"text": "追问"}]},
            ],
        )

    def test_api_payloads_keep_user_text_and_keys_in_expected_fields(self):
        selected = "  特意保留的空格 "
        chat_reply = {"choices": [{"message": {"content": "答复 " + FAKE_KEY}}]}
        cases = [
            (
                "openai",
                "https://api.openai.com/v1/chat/completions",
                {"Authorization": "Bearer " + FAKE_KEY},
                chat_reply,
            ),
            (
                "gemini",
                "https://generativelanguage.googleapis.com/v1beta/models/model:generateContent",
                {"x-goog-api-key": FAKE_KEY},
                {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {"text": "内部思考", "thought": True},
                                    {"text": "答复 " + FAKE_KEY},
                                ]
                            }
                        }
                    ]
                },
            ),
            (
                "deepseek",
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer " + FAKE_KEY},
                chat_reply,
            ),
        ]
        for provider, url, headers, response in cases:
            with self.subTest(provider=provider):
                with patch.object(coach, "_http_json", return_value=response) as http:
                    self.assertEqual(
                        coach._model_response(
                            provider, "model", FAKE_KEY, "规则", selected
                        ),
                        "答复 [密钥已隐藏]",
                    )
                actual_url, actual_headers, payload = http.call_args.args
                self.assertEqual(actual_url, url)
                self.assertEqual(actual_headers, headers)
                self.assertNotIn(FAKE_KEY, json.dumps(payload))
                if provider == "gemini":
                    self.assertEqual(
                        payload["contents"][0]["parts"][0]["text"], selected
                    )
                else:
                    self.assertEqual(
                        payload["messages"][-1], {"role": "user", "content": selected}
                    )
                self.assertNotIn("tools", payload)

    def test_upstream_error_never_returns_raw_payload(self):
        with patch.object(coach.urllib.request, "build_opener") as make:
            make.return_value.open.side_effect = HTTPError(
                "https://api.openai.com", 401, FAKE_KEY, {}, None
            )
            with self.assertRaises(coach.CoachError) as ctx:
                coach._http_json("https://api.openai.com", {}, {})
        self.assertEqual(ctx.exception.code, "provider_auth")
        self.assertNotIn(FAKE_KEY, str(ctx.exception))
        self.assertIsInstance(make.call_args.args[0], coach.NoRedirect)

    def test_cli_args_only_send_text_on_stdin(self):
        selected = "--dangerously-bypass-approvals-and-sandbox & echo fixture"
        item = {
            "type": "item.completed",
            "item": {"type": "agent_message", "text": "答复"},
        }
        result = subprocess.CompletedProcess(
            [], 0, stdout=json.dumps(item).encode("utf-8")
        )
        with tempfile.TemporaryDirectory() as auth_home:
            with patch.dict(os.environ, {"ATLAS_COACH_CODEX_HOME": auth_home}):
                with patch.object(
                    coach, "_run_cli_process", return_value=result
                ) as process:
                    self.assertEqual(
                        coach._codex_response("fake.exe", "fixture", "规则", selected),
                        "答复",
                    )
        args, cwd, stdin = process.call_args.args
        self.assertEqual(args[:2], ["fake.exe", "exec"])
        self.assertIn("--ephemeral", args)
        self.assertIn("read-only", args)
        self.assertIn('approval_policy="never"', args)
        self.assertIn("mcp_servers={}", args)
        self.assertIn("skills.include_instructions=false", args)
        self.assertNotIn(selected, args)
        self.assertTrue(stdin.decode("utf-8").endswith(selected))
        self.assertTrue(process.call_args.kwargs["use_auth"])
        self.assertFalse(Path(cwd).exists())
        with patch.dict(os.environ, {"OPENAI_API_KEY": FAKE_KEY}):
            self.assertNotIn(
                "OPENAI_API_KEY", coach._cli_env("temporary-root", use_auth=True)
            )

    def test_existing_global_codex_instructions_block_cli_request(self):
        with tempfile.TemporaryDirectory() as auth_home:
            with patch.dict(os.environ, {"ATLAS_COACH_CODEX_HOME": auth_home}):
                self.assertTrue(coach._codex_auth_isolated())
                (Path(auth_home) / "AGENTS.override.md").write_text(
                    "fixture", encoding="utf-8"
                )
                with patch.object(coach, "_run_cli_process") as process:
                    with self.assertRaises(coach.CoachError) as error:
                        coach._codex_response("fake.exe", "fixture", "规则", "资料")
                self.assertEqual(error.exception.code, "cli_isolation")
                process.assert_not_called()

    @unittest.skipUnless(os.name == "nt", "Windows DPAPI")
    def test_password_round_trip_uses_dpapi(self):
        with tempfile.TemporaryDirectory() as directory:
            keys = coach.LocalKeys(Path(directory))
            keys.write("openai", FAKE_KEY)
            protected = (
                Path(directory) / "coach-credentials" / "openai.dpapi"
            ).read_bytes()
            self.assertNotIn(FAKE_KEY.encode(), protected)
            self.assertTrue(keys.has("openai"))
            self.assertEqual(keys.read("openai"), FAKE_KEY)
            keys.write("openai", None)
            self.assertFalse(keys.has("openai"))


if __name__ == "__main__":
    unittest.main()
