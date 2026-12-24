import sys
import unittest

sys.path.insert(0, "scripts")
import numpy as np

import moments as m


class Core(unittest.TestCase):
    def test_iou(self):
        self.assertEqual(m.iou((0, 10), (0, 10)), 1)
        self.assertEqual(m.iou((0, 5), (5, 10)), 0)
        self.assertAlmostEqual(m.iou((0, 10), (5, 15)), 1 / 3)

    def test_proposals_find_the_bump_and_do_not_overlap(self):
        line = np.zeros(60)
        line[20:30] = 1
        found = m.propose(line, 60.0, 0.5, 0)
        self.assertEqual(found[0][:2], (20.0, 30.0))
        spans = sorted(p[:2] for p in found)
        self.assertTrue(all(a[1] <= b[0] for a, b in zip(spans, spans[1:])))

    def test_keyframes_respect_the_budget(self):
        th = np.random.default_rng(0).random((100, 8))
        for keys in (m.uniform_keyframes(100, 25), m.select_keyframes(th, 25)):
            self.assertLessEqual(len(keys), 25)
            self.assertEqual(keys, sorted(set(keys)))


if __name__ == "__main__":
    unittest.main()
