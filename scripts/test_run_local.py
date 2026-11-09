"""Configuration checks use temporary folders and never open the real databases."""
import importlib.util
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("run_local", Path(__file__).with_name("run-local.py"))
launcher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launcher)


class LocalConfigurationTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name).resolve()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.env = patch.dict(os.environ, {"PORT": str(self.port)}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.root_patch = patch.object(launcher, "ROOT", self.root)
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)

    def test_defaults_are_inside_project(self):
        self.assertEqual(launcher.configure(), self.port)
        self.assertEqual(os.environ["PRIEM_DATA_DIR"], str(self.root / "data/workspace"))
        self.assertEqual(os.environ["DATABASE_URL"], f"sqlite:///{self.root / 'data/medsecretar.db'}")
        self.assertFalse((self.root / "data").exists())

    def test_env_file_precedes_defaults_but_not_explicit_environment(self):
        (self.root / ".env").write_text('PORT=1\nWHISPER_MODEL=base\nPRIEM_DATA_DIR="my files"\n')
        self.assertEqual(launcher.configure(), self.port)
        self.assertEqual(os.environ["WHISPER_MODEL"], "base")
        self.assertTrue(os.environ["PRIEM_DATA_DIR"].endswith("my files"))

    def test_bad_ports_have_clear_errors(self):
        for value in ["", "abc", "0", "65536", "-1"]:
            with self.subTest(port=value), patch.dict(os.environ, {"PORT": value}):
                with self.assertRaisesRegex(SystemExit, "PORT"):
                    launcher.configure()

    def test_occupied_port_does_not_start_another_server(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", self.port))
            sock.listen()
            with self.assertRaisesRegex(SystemExit, "недоступен"):
                launcher.configure()

    def test_empty_data_path_is_rejected(self):
        os.environ["PRIEM_DATA_DIR"] = " "
        with self.assertRaisesRegex(SystemExit, "пустыми"):
            launcher.configure()


if __name__ == "__main__":
    unittest.main()
