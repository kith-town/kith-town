/**
 * How many players a campaign takes: its own limit, or that of a game site it is linked to where
 * that is lower, so nobody joins here whom the site has no seat for. Null for any number.
 * `id` is SQL for the campaign's id.
 */
export const takesSql = (id: string): string => `(SELECT min(n) FROM (
  SELECT own.capacity AS n FROM campaigns own WHERE own.id = ${id}
  UNION ALL SELECT l.takes FROM site_links l WHERE l.campaign_id = ${id}))`

/**
 * How many seats of a campaign are held but for `person`'s: its roster's players and, while it
 * forms, whoever is signed up In besides. Both are SQL for an id.
 */
export const seatsHeldSql = (id: string, person = "''"): string => `(SELECT count(*) FROM (
  SELECT m.user_id FROM campaign_members m
    WHERE m.campaign_id = ${id} AND m.user_id != ${person} AND m.role = 'player' AND m.ghost = 0
  UNION SELECT s.user_id FROM signups s JOIN campaigns f ON f.id = s.target_id AND f.state = 'FORMING'
    WHERE s.target_type = 'campaign_forming' AND s.target_id = ${id} AND s.state = 'in'
      AND s.user_id != ${person} AND NOT EXISTS (SELECT 1 FROM campaign_members m
        WHERE m.campaign_id = ${id} AND m.user_id = s.user_id)))`
