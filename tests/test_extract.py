"""The Web Fun Pack's pages as extract/extract.py writes them. No game data needed: python -m unittest discover -s tests"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'extract'))
import extract  # noqa: E402


class ReadyPage(unittest.TestCase):
    def page(self, html, name='index.htm', files=()):
        return extract.ready_page(html, name, {f.lower(): f for f in files})

    def test_links_to_the_companies_sites_lead_to_the_internet_archive(self):
        out = self.page(b'<A HREF="http://www.petz.com/">x</A>')
        self.assertIn(b' href="%s/%s"' % (extract.ARCHIVE.encode(), extract.SITES['www.petz.com'].encode()), out)
        self.assertIn(b'data-HREF="http://www.petz.com/"', out)

    def test_a_link_to_any_other_site_leads_nowhere(self):
        self.assertNotIn(b' href=', self.page(b'<a href="http://unknown.example/">x</a>'))

    def test_a_link_has_the_capitals_of_its_file(self):
        self.assertIn(b'"Pics/Paw.GIF"', self.page(b'<img src="pics/paw.gif">', files=['Pics/Paw.GIF']))
        self.assertIn(b'"../Main.HTM#top"', self.page(b'<a href="..\\main.htm#top">', 'Sub/page.htm', ['Main.HTM']))

    def test_a_link_to_a_file_that_is_not_there_stays(self):
        self.assertIn(b'"x.htm"', self.page(b'<a href="x.htm">x</a>'))

    def test_letters_outside_ascii_are_written_as_numbers(self):
        self.assertEqual(self.page(b'\xa9 1999'), b'&#169; 1999')


if __name__ == '__main__':
    unittest.main()
