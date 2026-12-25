from nominations import *
import unittest
class Check(unittest.TestCase):
    def test_rating(self):
        clutch=dict(kind="Touchdown",down="4th",quarter="4",clock="0:08",score=["17","21"],gain=12)
        self.assertGreater(assess(clutch)[0],assess(dict(kind="Touchdown",gain=80))[0])
        self.assertIn("one-score",assess(clutch)[1])
    def test_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            movie=d/"sample.mp4"
            subprocess.run([str(FF),"-loglevel","error","-f","lavfi","-i","testsrc2=duration=5:size=640x360:rate=30","-c:v","libx264",str(movie)],check=True)
            key=signature(movie)
            (d/"League.json").write_text(json.dumps(dict(matches={key:dict(path=str(movie),week=5,season=4)})))
            sample=dict(start=1,end=3,kind="Touchdown",side=0,title="Return",quarter="4",clock="0:32",score=["14","17"],playerTag=dict(side=0,name="Test"))
            (d/(key+".json")).write_text(json.dumps(dict(teams=["A","B"],source=key,plays=[sample,dict(sample,hidden=True),dict(sample,duplicateOf=0)])))
            rows=candidates(d)
            self.assertEqual(len(rows),1);self.assertEqual(rows[0][0]["info"]["player"],"Test")
            video=render(rows[0],d)
            self.assertIn(b"avc1",video)
            seconds=float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",str(d/"Genesis.mp4")]))
            self.assertAlmostEqual(seconds,2,places=1)
            movie.write_bytes(b"changed")
            self.assertRaises(ValueError,render,rows[0],d)
if __name__=="__main__":unittest.main()
