-- Read-only aggregate evidence, beta only. No account IDs, usernames or emails.
select
 (select enabled from beta_internal.live_gift_lab_release where singleton) as laboratory_enabled,
 (select count(*) from beta_internal.live_gift_lab_testers) as authorized_testers,
 count(*) as rooms,
 count(*) filter(where state='ended') as ended_rooms
from beta_internal.live_gift_lab_rooms;
select r.state, count(e.id) as gifts,coalesce(sum(e.coins),0) as fictional_gross,
 coalesce(sum(e.coins),0)*0.30 as fictional_creator_net
from beta_internal.live_gift_lab_rooms r
left join beta_internal.live_gift_lab_events e on e.room_id=r.id
group by r.state
order by r.state;
