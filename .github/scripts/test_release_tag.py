"""Release tags are versions (v1.1), never guessed. No network or git needed."""

import unittest

from release_tag import NoVersion, pick

TAGS = ['v2026.10.22', 'v2026.10.24', 'v2026.12.14', 'v2026.12.27', 'v1.0', 'v1.1']


class Promotion(unittest.TestCase):
    def test_takes_the_version_from_the_title(self):
        self.assertEqual(pick(TAGS, title='Promote staging → main: v1.2 (2026-12-27)', head='staging'), 'v1.2')

    def test_a_major_version(self):
        self.assertEqual(pick(TAGS, title='Promote staging → main: v2.0', head='staging'), 'v2.0')

    def test_a_title_without_a_version_stops(self):
        with self.assertRaisesRegex(NoVersion, 'Put one version'):
            pick(TAGS, title='Promote staging → main (2026-12-27)', head='staging')

    def test_a_date_is_not_a_version(self):
        with self.assertRaises(NoVersion):
            pick(TAGS, title='Promote staging → main: v2026.12.28', head='staging')

    def test_two_versions_in_the_title_stop(self):
        with self.assertRaises(NoVersion):
            pick(TAGS, title='v1.2 or v1.3?', head='staging')

    def test_an_existing_version_stops(self):
        with self.assertRaisesRegex(NoVersion, 'already a tag'):
            pick(TAGS, title='Promote staging → main: v1.1', head='staging')

    def test_an_older_version_stops(self):
        with self.assertRaisesRegex(NoVersion, 'not newer'):
            pick(TAGS + ['v1.3'], title='Promote staging → main: v1.2', head='staging')


class Hotfix(unittest.TestCase):
    def test_bumps_the_patch_of_the_latest_version(self):
        self.assertEqual(pick(TAGS, title='Fix sign-in', head='hotfix/sign-in'), 'v1.1.1')

    def test_a_second_hotfix(self):
        self.assertEqual(pick(TAGS + ['v1.1.1'], head='hotfix/more'), 'v1.1.2')

    def test_ignores_old_date_tags(self):
        with self.assertRaisesRegex(NoVersion, 'No earlier version'):
            pick(['v2026.12.14'], head='hotfix/x')


class ByHand(unittest.TestCase):
    def test_uses_the_given_version(self):
        self.assertEqual(pick(TAGS, given='v1.2'), 'v1.2')

    def test_adds_the_v(self):
        self.assertEqual(pick(TAGS, given='1.2'), 'v1.2')

    def test_refuses_a_non_version(self):
        with self.assertRaisesRegex(NoVersion, 'not a version'):
            pick(TAGS, given='latest')


if __name__ == '__main__':
    unittest.main()
