import unittest
from ember import Ember, evaluate


def windows(mad=200, green=0):
    return [(150 * i, 18 * i, mad, green) for i in range(1, 10)]


class Response(unittest.TestCase):
    def setUp(self):
        self.groups = dict(quiet=windows(), first=windows(1200, 48), gap=windows(),
                           second=windows(1000, 38), recovery=windows())

    def test_background_knock(self):
        self.groups["quiet"][0] = (150, 18, 1750, 63)
        self.assertEqual(evaluate(self.groups)["status"], "pass")
        self.groups["quiet"] = windows(1750, 63)
        self.assertEqual(evaluate(self.groups)["status"], "inconclusive")

    def test_audio_and_green_must_coincide(self):
        for bad in (windows(200, 60), windows(900, 0), windows(200, 60)[:5] + windows(1200, 0)[5:]):
            self.groups["second"] = bad
            self.assertEqual(evaluate(self.groups)["status"], "fail")

    def test_no_recovery(self):
        self.groups["gap"] = windows(600, 30)
        self.assertEqual(evaluate(self.groups)["status"], "fail")

    def test_driver_error_or_stalled_counter(self):
        from io import BytesIO
        sample = b"@EMBER 1 2000 100 0 210.1 0 0 5\n"
        reader = Ember(BytesIO(sample + sample))
        reader.sample()
        with self.assertRaises(ValueError):
            reader.sample()
        with self.assertRaises(ValueError):
            Ember(BytesIO(sample.replace(b"100 0", b"100 1"))).sample()


if __name__ == "__main__":
    unittest.main()
