"""Challenge a friend's recorded time with a second browser profile."""
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

from playwright.async_api import expect


async def verify_pace_invitation(browser, base, shell, sender, evidence):
    from daily_waterway_smoke import reach_buoy

    # Grant clipboard only on the local test origin. The normal click writes the actual invite.
    await sender.context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=base)
    await sender.bring_to_front()
    await sender.locator('#daily-waterway-share').click()
    await expect(sender.locator('#daily-waterway-lobby .waterway-invitation [role=status]')).to_contain_text('복사')
    text = await sender.evaluate('navigator.clipboard.readText()')
    url = text.splitlines()[-1]
    query = parse_qs(urlsplit(url).query)
    assert urlsplit(url).netloc == urlsplit(base).netloc and set(query) == {'pace', 'waterway'} and not urlsplit(url).fragment
    target = int(query['pace'][0])
    assert query['waterway'] == ['2026-12-02'] and target == int(await sender.locator('#daily-waterway-lobby').get_attribute('data-ticks'))

    context = await browser.new_context(viewport={'width': 1280, 'height': 800}, locale='ko-KR')
    try:
        peer = await context.new_page()
        observed = shell.PublicState(peer)
        await peer.clock.set_fixed_time(datetime(2026, 12, 2, 3, tzinfo=timezone.utc))
        # Messengers may attach referral tags. Only the original day and pace enter the game.
        await peer.goto(url + '&utm_source=friend&fbclid=referral')
        await expect(peer.locator('#screen-title')).to_contain_text(f'초대 기록 {target / 10:.1f}초')
        assert not observed.state
        await peer.locator('#waterway-title-start').click()
        await shell.until(lambda: observed.state.get('phase') == 'playing' and observed.me(), 'independent invited course')
        assert observed.state['practice'] and observed.state['mapId'] == 'candy'
        await expect(peer.locator('#daily-waterway-hud .waterway-comparison')).to_have_text(f'초대 기록 {target / 10:.1f}초')
        assert not await peer.locator('#daily-waterway-lobby').get_attribute('data-ticks'), 'Received pace must not create a local best'
        await peer.locator('#arena').focus()
        await reach_buoy(peer, observed, shell)
        await peer.keyboard.press('Space')
        await expect(peer.locator('#daily-waterway-status')).to_have_attribute('data-stage', 'escape')
        await reach_buoy(peer, observed, shell)
        hud = peer.locator('#daily-waterway-hud')
        await expect(hud).to_have_attribute('data-stage', 'complete')
        elapsed = int(await hud.get_attribute('data-ticks'))
        expected = ('동점' if elapsed == target else
                    f'{abs(elapsed - target) / 10:.1f}초 ' + ('빨라요' if elapsed < target else '늦어요'))
        await expect(hud.locator('.waterway-comparison')).to_contain_text(expected)
        assert int(await peer.locator('#daily-waterway-lobby').get_attribute('data-ticks')) == elapsed
        await peer.screenshot(path=str(evidence.directory / 'waterway-invited-completion.png'))
        await peer.clock.set_fixed_time(datetime(2026, 12, 3, 3, tzinfo=timezone.utc))
        await context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=base)
        await peer.bring_to_front()
        await hud.locator('button.waterway-share-button').click()
        await expect(hud.locator('.waterway-invitation [role=status]')).to_contain_text('복사')
        after_midnight = (await peer.evaluate('navigator.clipboard.readText()')).splitlines()
        assert '2026-12-02' in after_midnight[0] and f'{elapsed / 10:.1f}초' in after_midnight[0]
        assert parse_qs(urlsplit(after_midnight[-1]).query) == {'waterway':['2026-12-03']}
        await peer.locator('#leave-button').click()
        # The originally received invitation also explains why its old pace is unavailable.
        await peer.goto(url)
        await expect(peer.locator('#waterway-title-start')).to_have_text('오늘 코스 시작')
        await expect(peer.locator('#screen-title')).to_contain_text('날짜가 달라요')
        assert not await peer.locator('#screen-title').get_by_text(f'초대 기록 {target / 10:.1f}초').count()
        assert not observed.errors, observed.errors
        print(f'PASS: independent waterway invite, {target} reference ticks, {elapsed} completed ticks, diff and expiry', flush=True)
        return {'referenceTicks': target, 'entrantTicks': elapsed, 'comparison': expected, 'expiredTomorrow': True}
    finally:
        await context.close()
