import './biz.css'; import { Hub } from './hub.jsx';
import { Service, Services } from './services.jsx'; import { Member, Team } from './team.jsx'; import { Schedule } from './schedule.jsx'; import { Room, Rooms } from './rooms.jsx';
import { MyPay } from './mypay.jsx'; import { Flood } from './flood.jsx'; import { TimeOff } from './timeoff.jsx'; import { Settings } from './settings.jsx'; import { Look, Works } from './look.jsx'; import { Share } from './share.jsx';
export const BIZ = { biz: Hub, services: Services, service: Service, team: Team, member: Member, schedule: Schedule, rooms: Rooms, room: Room, timeoff: TimeOff, settings: Settings, share: Share, look: Look, works: Works, mypay: MyPay, flood: Flood };
