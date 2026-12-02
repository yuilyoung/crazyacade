"""Finish a daily waterway in an ordinary browser using keyboard and server snapshots."""
from datetime import datetime, timezone
import json
import re

from playwright.async_api import expect

from arena_smoke_helpers import route


async def reach_buoy(page, observed, shell):
    """Read the advertised waypoint, then press the same controls as a player."""
    status = page.locator('#daily-waterway-status')
    goal = (int(await status.get_attribute('data-target-x')), int(await status.get_attribute('data-target-y')))
    start = (observed.me()['x'], observed.me()['y'])
    steps = route(observed.state, start, goal)
    assert steps, f'No walkable route from {start} to daily buoy {goal}'
    for key, x, y in steps:
        tick_before = observed.state['tick']
        # A physical tap queues one step through cooldown. Holding until a
        # polling test sees a packet can overshoot a buoy on a busy runner.
        await page.keyboard.press(key)
        try:
            await shell.until(lambda: (observed.me()['x'], observed.me()['y']) == (x, y), f'daily move to {x},{y}', 3)
        except AssertionError as error:
            samples = []
            for state in observed.messages:
                if state.get('type') != 'state' or state.get('tick', 0) < tick_before:
                    continue
                actor = next((p for p in state['players'] if p['id'] == observed.player_id), {})
                samples.append((state['tick'], actor.get('x'), actor.get('y'), actor.get('bubbleTicks'),
                                [(orb['x'], orb['y']) for orb in state['orbs']]))
            raise AssertionError(f'{error}; inputs={list(observed.inputs)[-16:]}; ticks, position, bubble, orbs={samples}') from error
    return goal


async def verify_daily_waterway(browser, base, shell, evidence):
    context = await browser.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR')
    page = await context.new_page()
    observed = shell.PublicState(page)
    try:
        # Only Date is pinned to select a reproducible Seoul day. The Node server,
        # its match ticks and the browser's timers and animation frames run normally.
        await page.clock.set_fixed_time(datetime(2026, 12, 2, 3, tzinfo=timezone.utc))
        await page.goto(base)
        await shell.open_lobby(page)
        await page.locator('#screen-lobby .shell-lobby-menu [data-screen="maps"]').click()
        await page.locator('input[name="mapId"][value="canal"]').check()
        await page.locator('#item-mode').uncheck()
        await page.locator('#screen-maps button[data-screen="lobby"]').first.click()
        start = page.locator('#daily-waterway-start')
        await expect(start).to_have_accessible_name(re.compile('물길|도전|코스'))
        await start.focus()
        await page.keyboard.press('Enter')
        await shell.screen(page, 'battle')
        await shell.until(lambda: observed.state.get('phase') == 'playing' and observed.me(), 'daily AI practice')
        first_room = observed.state['roomId']
        assert observed.state['practice'] and sum(p['isBot'] for p in observed.state['players']) == 7
        assert observed.state.get('ranked') is not True
        daily_map = observed.state['mapId']
        assert daily_map == 'candy', 'The Seoul day must resolve to the same published route for every player'
        status = page.locator('#daily-waterway-status')
        await expect(status).to_be_visible()
        await expect(status).to_have_attribute('role', 'status')
        await expect(status).to_have_attribute('aria-live', 'polite')
        await expect(status).to_have_attribute('data-stage', 'route')
        await page.locator('#arena').focus()
        plant = await reach_buoy(page, observed, shell)
        await expect(status).to_have_attribute('data-stage', 'plant')
        await page.screenshot(path=str(evidence.directory / 'daily-waterway-buoy.jpg'), type='jpeg', quality=86)
        await page.keyboard.press('Space')
        await shell.until(lambda: any((o['x'], o['y']) == plant and o['ownerId'] == observed.player_id
                                      for o in observed.state.get('orbs', [])), 'own orb on the marked tile')
        await expect(status).to_have_attribute('data-stage', 'escape')
        escape = await reach_buoy(page, observed, shell)
        await expect(status).to_have_attribute('data-stage', 'complete', timeout=6000)
        assert observed.me()['alive'] and observed.state['roomId'] == first_room
        await page.screenshot(path=str(evidence.directory / 'daily-waterway-complete.jpg'), type='jpeg', quality=86)

        await page.locator('#daily-waterway-retry').click()
        await shell.until(lambda: observed.state.get('roomId') != first_room and
                          observed.state.get('phase') == 'playing', 'retry starts a fresh daily match')
        await expect(status).to_have_attribute('data-stage', 'route')
        assert observed.state['mapId'] == daily_map
        retry_room = observed.state['roomId']
        await page.locator('#arena').focus()
        await reach_buoy(page, observed, shell)
        await expect(status).to_have_attribute('data-stage', 'plant')
        await page.reload()
        await shell.screen(page, 'battle')
        await expect(status).to_have_attribute('data-stage', 'plant')
        assert observed.state['roomId'] == retry_room
        await page.locator('#arena').focus()
        await page.keyboard.press('Space')
        await expect(status).to_have_attribute('data-stage', 'escape')
        # Staying at the launch buoy lets the real fuse expire and must not replace the previous record.
        await expect(status).to_have_attribute('data-stage', 'failed')
        await page.locator('#leave-button').click()
        await shell.screen(page, 'lobby')
        best = page.locator('#daily-waterway-best')
        await expect(best).to_be_visible()
        completed_record = (await best.inner_text()).strip()
        assert re.search(r'\d+(\.\d+)?\s*초', completed_record), 'A completed daily must expose the recorded time'
        # Ordinary practice must use the original selection and have no daily goal.
        await page.locator('#quick-practice').click()
        await shell.until(lambda: observed.state.get('phase') == 'playing' and
                          observed.state.get('mapId') == 'canal' and observed.state['itemMode'] is False,
                          'normal practice retains map and item setting')
        await expect(status).to_be_hidden()
        await page.locator('#leave-button').click()
        await page.reload()
        await shell.open_lobby(page)
        await expect(best).to_have_text(completed_record)
        from friend_journal_smoke import check_earned_in_lobby
        await check_earned_in_lobby(page, ['star-ray'])
        await page.screenshot(path=str(evidence.directory / 'daily-waterway-lobby.jpg'), type='jpeg', quality=86)
        from waterway_invite_smoke import verify_pace_invitation
        invitation = await verify_pace_invitation(browser, base, shell, page, evidence)
        assert not observed.errors, observed.errors
        report = {'courseDay': '2026-12-02', 'map': daily_map, 'plant': plant, 'escape': escape,
                  'bestAfterReload': completed_record, 'activeRetryResumed': True, 'failedWhenCaught': True,
                  'normalPractice': {'map': 'canal', 'itemMode': False}, 'invitation': invitation}
        (evidence.directory / 'daily-waterway.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        return report
    finally:
        await context.close()
