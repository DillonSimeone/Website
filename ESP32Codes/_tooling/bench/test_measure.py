import unittest
from dataclasses import replace
from measure import Reader, parse, assess, fault


def block(level=3, low=0, high=0):
    frame = parse(b"@C3BENCH 1 1 1200 1800 2200 0 0 2 0 0 off\n")
    return [replace(frame, rms=level, low=low, high=high)] * 10


class Stream:
    def __init__(self):
        self.index = 0
        self.colors = ["off", "off"]

    def reset_input_buffer(self):
        pass

    def write(self, command):
        assert command == b"BENCHLED\n"
        self.colors.extend(color for color in ["red", "green", "blue", "white", "off"] for _ in range(6))

    def readline(self, _size):
        self.index += 1
        return f"@C3BENCH 1 {self.index} {205 * self.index} 1750 1780 0 0 3 0 0 {self.colors.pop(0)}\n".encode()


class Measurements(unittest.TestCase):
    def test_stuck_and_clipping(self):
        frame = block()[0]
        for raw in (0, 4095):
            self.assertIn("stuck", fault([replace(frame, minimum=raw, maximum=raw, clipped=800)]))
        self.assertIn("clipped", fault([replace(frame, clipped=9)]))
        self.assertIn("deadlines", fault([replace(frame, late=9)]))

    def test_malformed(self):
        for data in (b"@C3BENCH 1 bad", b"@C3BENCH 1 1 1200 1800 2200 0 0 nan 0 0 off"):
            with self.assertRaises(ValueError):
                parse(data)

    def test_led_timing_and_missing_frame(self):
        reader = Reader(Stream())
        self.assertEqual(reader.led()["sequence"], "pass")
        reader.stream.index += 1
        with self.assertRaises(ValueError):
            reader.next()

    def test_tone_order_and_recovery(self):
        bursts = [block(40, low=47), block(40, high=47)]
        self.assertEqual(assess(block(), bursts, block(), "tones", block())["status"], "pass")
        self.assertEqual(assess(block(), bursts[::-1], block(), "tones", block())["status"], "fail")
        self.assertEqual(assess(block(), bursts, block(30), "phone", block())["status"], "fail")

    def test_phone_does_not_require_tonal_response(self):
        sustained = [block(22), block(22)]
        self.assertEqual(assess(block(), sustained, block(), "phone", block(22))["status"], "fail")
        for mode in ("phone", "voice"):
            self.assertEqual(assess(block(), [block(22), block(26)], block(), mode, block())["status"], "pass")
            self.assertEqual(assess(block(), [block(22), block()], block(), mode, block())["status"], "fail")


if __name__ == "__main__":
    unittest.main()
