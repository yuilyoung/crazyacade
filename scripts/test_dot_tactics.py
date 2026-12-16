import unittest
from dot_tactics import plan, forecast

def snapshot(**kw):
    return dict(phase='playing',arena=dict(width=8,height=7),
                players=[dict(role='assistant',x=3,y=3,alive=True,bubbleTicks=0,canPlaceOrb=False,range=3),
                         dict(role='ally',x=5,y=3,alive=True,bubbleTicks=0),
                         dict(role='enemy',x=7,y=6,alive=True,bubbleTicks=0)],
                solid=[],crates=[],orbs=[],waves=[],items=[]) | kw

def orb(x,y,fuse=4,span=3,owner='enemy'):
    return dict(x=x,y=y,fuse=fuse,range=span,owner=owner)

class Tactics(unittest.TestCase):
    def test_leave_blast_lane(self):
        s=snapshot(orbs=[orb(1,3)])
        self.assertIn(plan(s),('up','down'))
    def test_active_wave_overrides_ally_pursuit(self):
        s=snapshot(waves=[dict(x=4,y=3,ttl=3)])
        self.assertNotEqual(plan(s),'right')
    def test_rescues_nearby_ally_over_items(self):
        s=snapshot(items=[dict(x=3,y=2,type='speed')])
        s['players'][1]['bubbleTicks']=14
        self.assertEqual(plan(s),'right')
    def test_blast_chain_respects_walls_and_uses_earliest_fuse(self):
        s=snapshot(orbs=[orb(1,3,3),orb(3,3,20,span=2)],solid=[[3,4]])
        hazards,_=forecast(s)
        self.assertNotIn((3,5),hazards)
        self.assertIn((3,2),hazards)
        self.assertEqual(hazards[(3,2)][0][0],3)
    def test_self_wave_does_not_mask_foreign_wave(self):
        s=snapshot(orbs=[orb(1,3,3,owner='assistant'),orb(3,3,20,span=2)])
        hazards,_=forecast(s)
        self.assertEqual(hazards[(3,2)][0][0],3)
    def test_never_places_when_ally_is_in_blast_cross(self):
        s=snapshot(crates=[[3,4]])
        s['players'][0]['canPlaceOrb']=True
        self.assertNotEqual(plan(s),'place_orb')
    def test_uses_open_escape_before_bombing_adjacent_crate(self):
        s=snapshot(crates=[[3,4]])
        s['players'][0]['canPlaceOrb']=True
        s['players'][1]['x'],s['players'][1]['y']=7,6
        self.assertEqual(plan(s),'place_orb')
    def test_captured_cannot_send_actions(self):
        s=snapshot()
        s['players'][0]['bubbleTicks']=12
        self.assertIsNone(plan(s))

if __name__=='__main__': unittest.main()
