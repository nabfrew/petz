// All rooms, by the names of their scenes.
import { AdoptionCenter } from './adoption-center';
import { BackYard } from './back-yard';
import { Beach } from './beach';
import { ClothesCloset, ToyCloset } from './closets';
import { FamilyRoom } from './family-room';
import { Arabia, SouthSeas } from './far-places';
import { GypsyCircus } from './gypsy-circus';
import { Kitchen } from './kitchen';
import type { RoomKind } from './room';
import { SnowScene } from './snow-scene';
import { wayTo } from './transition';
import { WildWest } from './wild-west';

export const ROOMS: Readonly<Record<string, RoomKind>> = {
  Adoption_Center: AdoptionCenter, Kitchen, Family_Room: FamilyRoom, Back_Yard: BackYard, Beach,
  Toy_Closet: ToyCloset, Clothes_Closet: ClothesCloset,
  Arabia, Gypsy_Circus: GypsyCircus, Snow_Scene: SnowScene, South_Seas_Island: SouthSeas, Wild_West: WildWest,
  ArabiaTrn: wayTo('Arabia', [240, 12]),
  Gypsy_CircusTrn: wayTo('Gypsy_Circus', [240, 12]),
  Snow_SceneTrn: wayTo('Snow_Scene', [242, 18]),
  South_Seas_IslandTrn: wayTo('South_Seas_Island', [240, 10]),
  Wild_WestTrn: wayTo('Wild_West', [240, 25]),
};
