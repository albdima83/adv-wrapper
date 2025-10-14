import { Ad } from "@dailymotion/vast-client";

export interface VASTAdAdEnriched extends Ad {
	adsSlotStandalone: Array<Ad> | undefined;
	uuid: string;
}
