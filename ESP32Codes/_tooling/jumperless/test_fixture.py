"""Exercise the MicroPython routing program with a fake matrix and no serial I/O."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fixture import interfaces, snapshot
from restart import check_serial


class Matrix:
    ADC0, ADC1, ADC2, ADC3 = range(100, 104)
    BOTTOM_RAIL = 105
    ADC4 = 109
    GND = 106
    RX = 107

    def __init__(self):
        self.volts = 0
        self.routes = []
        self.history = []
        self.nodes = ["GND", "TOP_R", "BOT_R", "DAC_0", "DAC_1", "GP_7,D2", "GP_8,D3"]
        self.external = False
        self.failure = False

    def get_num_paths(self, duplicates):
        return len(self.routes)

    def get_path_info(self, index):
        a, b = sorted(self.routes[index])
        return {"node1": a, "node2": b, "chips": [0, 10, -1, -1]}

    def get_num_nets(self):
        return len(self.nodes)

    def get_net_nodes(self, index):
        return self.nodes[index - 1]

    def dac_get(self, channel):
        return self.volts

    def dac_set(self, channel, value):
        self.volts = value

    def connect(self, a, b, duplicates):
        self.routes.append((a, b))
        self.history.append((a, b))

    def disconnect(self, a, b):
        self.routes.remove((a, b))

    def adc_get(self, index):
        if self.external:
            return [5, 0, 3.3, 0][index]
        if (1, self.BOTTOM_RAIL) in self.routes:
            if self.failure:
                raise RuntimeError("ADC fault")
            return [4.1, 0.7, 3.7, 4.8][index]
        return [0, 0, 0, self.volts][index]


def simulate(matrix, mode):
    clock = SimpleNamespace(sleep_ms=lambda _: None, sleep=lambda _: None)
    program = Path(__file__).with_name("matrix.py").read_text(encoding="ascii")
    with patch.dict(sys.modules, {"jumperless": matrix, "time": clock}):
        with patch("fixture.execute", return_value=repr(matrix.nodes)):
            original = snapshot(None)
        exec(program, {"mode": mode, "original": original, "print": lambda *args: None})


class FixtureTest(unittest.TestCase):
    def test_nonsequential_ports(self):
        ports = [SimpleNamespace(vid=0x1D50, pid=0xACAB, location=loc, device=name)
                 for loc, name in [(None, "COM8"), ("a:x.6", "COM9"), ("a:x.2", "COM10"), ("a:x.4", "COM7")]]
        self.assertEqual(interfaces(ports), ("COM7", "COM10"))
        with self.assertRaises(RuntimeError):
            interfaces(ports + ports)

    def test_unexpected_wiring_and_power(self):
        board = Matrix()
        board.nodes.append("DAC_1,3")
        with self.assertRaisesRegex(RuntimeError, "Unexpected nets"):
            simulate(board, "boot")
        self.assertFalse(board.history)
        board = Matrix()
        board.external = True
        with self.assertRaises(ValueError):
            simulate(board, "download")
        self.assertNotIn((1, board.BOTTOM_RAIL), board.history)
        self.assertFalse(board.routes)

    def test_rx_only(self):
        for mode in ("boot", "download", "observe"):
            board = Matrix()
            board.external = mode == "observe"
            simulate(board, mode)
            self.assertEqual((35, 2) in board.history, mode == "download")
            self.assertEqual((1, board.BOTTOM_RAIL) in board.history, mode != "observe")
            self.assertIn((38, board.RX), board.history)
            self.assertFalse(board.routes)
            self.assertEqual(board.volts, 0)

    def test_v5_internal_buffer_is_preserved(self):
        board = Matrix()
        board.nodes[3] = "DAC_0,BUF_IN"
        simulate(board, "download")
        self.assertEqual(board.nodes[3], "DAC_0,BUF_IN")
        self.assertFalse(board.routes)
        board.nodes[3] = "DAC_0,BUF_IN,37"
        with self.assertRaisesRegex(RuntimeError, "Unexpected nets"):
            simulate(board, "boot")

    def test_restart_wiring_and_cleanup(self):
        program = Path(__file__).with_name("restart_matrix.py").read_text(encoding="ascii")
        for operation in ("flash", "verify", "run"):
            for safe in (True, False):
                board = Matrix()
                board.TX = 108
                board.D0 = 70
                board.D1 = 71
                original = list(board.nodes)
                board.nodes += ["UART_Rx,D1", "UART_Tx,D0"]
                board.routes += [(board.RX, board.D1), (board.TX, board.D0)]

                def remove(a, b):
                    board.routes.remove((a, b))
                    if b in (board.D0, board.D1):
                        board.nodes.remove("UART_Rx,D1" if b == board.D1 else "UART_Tx,D0")

                def measure(channel):
                    if not board.volts:
                        return 0
                    return [4.1, 0.1 if safe else 0.7, 3.4, 0, 0.1 if safe else 0.7][channel]

                board.disconnect = remove
                board.adc_get = measure
                elapsed = iter([0, 400000])
                clock = SimpleNamespace(sleep_ms=lambda _: None, ticks_ms=lambda: 0,
                                        ticks_diff=lambda *_: next(elapsed))
                events = []
                env = {"original": original, "operation": operation,
                       "print": lambda event, *args: events.append(event)}
                with patch.dict(sys.modules, {"jumperless": board, "time": clock}):
                    if safe or operation == "run":
                        exec(program, env)
                        self.assertEqual("MARGIN" in events, not safe)
                        self.assertEqual(events[-1], "RESTORED")
                    else:
                        with self.assertRaisesRegex(ValueError, "Unsafe UART"):
                            exec(program, env)
                self.assertEqual((37, board.TX) in board.history, safe and operation != "run")
                self.assertEqual((35, 2) in board.history, operation != "run")
                self.assertEqual((2, board.ADC4) in board.history, operation == "run")
                self.assertEqual(board.nodes, original)
                self.assertFalse(board.routes)
                self.assertEqual(board.volts, 0)

    def test_reject_indirect_path_before_power(self):
        board = Matrix()
        board.TX = 108
        board.adc_get = lambda _: 0
        board.get_path_info = lambda index: {"node1": 1, "node2": board.BOTTOM_RAIL,
                                              "chips": [0, 10, 2, 2]}
        clock = SimpleNamespace(sleep_ms=lambda _: None)
        program = Path(__file__).with_name("restart_matrix.py").read_text(encoding="ascii")
        env = {"original": list(board.nodes), "operation": "run", "print": lambda *args: None}
        with patch.dict(sys.modules, {"jumperless": board, "time": clock}):
            with patch.object(board, "dac_set", wraps=board.dac_set) as set_voltage:
                with self.assertRaisesRegex(ValueError, "Missing direct power path"):
                    exec(program, env)
                set_voltage.assert_called_once_with(board.BOTTOM_RAIL, 0)
        self.assertFalse(board.routes)

    def test_stop_on_brownout(self):
        check_serial(b"rst:0x1 (POWERON)")
        for banner in (b"rst:0xf (BROWNOUT_RST)", b"Brownout detector was triggered"):
            with self.assertRaisesRegex(RuntimeError, "brownout"):
                check_serial(banner)

    def test_cleanup_on_adc_failure(self):
        board = Matrix()
        board.failure = True
        with self.assertRaisesRegex(RuntimeError, "ADC fault"):
            simulate(board, "boot")
        self.assertFalse(board.routes)
        self.assertEqual(board.volts, 0)


if __name__ == "__main__":
    unittest.main()
