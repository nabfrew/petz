// The clothes.js entry points the pet's save / load code calls (petinit.js, oberon.js),
// set by clothes.js when it loads: a leaf module, so those files need no import of clothes.js
// (whose toy classes would close an import cycle through petbrain.js).
export const clothesHooks = {
  dressSaved: null,          // (pet, raw specs) -> dressed (LnzInfo::LoadClothes)
  specsOf: null,             // (Clothing) -> the 0xD04 bytes (Clothing::SaveClothingSpec)
  preloadSavedKits: null,    // async (io, [raw specs]) -> the kits loaded
  takeOffAll: null,          // (Clothing) -> what was on (paint.js: Clothing::TakeOffAll)
  dressLnz: null,            // (pet) -> dressed by its own LNZ (petinit.js NewPet: Clothing::Clothing 0x00404FA0)
  preloadLnzKits: null,      // async (io, Linez) -> the kits its clothing lines name loaded
  putOnAll: null,            // (Clothing, drawer, flag) (paint.js: Clothing::PutOnAll)
};
