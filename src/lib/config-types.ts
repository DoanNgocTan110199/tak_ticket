export type FaceBoxConfig = {
  id: string;
  matchIds: string[];
  baseUrl: string;
  username: string;
  password: string;
};

export type BarrierConfig = {
  id: string;
  deviceType: "TAK.01" | "VHB.01" | string;
  host: string;
  port: number;
  reader: string;
};

export type GateConfig = {
  id: string;
  name: string;
  vehicleKind: "Pedestrian" | "Car" | "Moto";
  entryLaneId: string;
  exitLaneId: string;
  faceBoxIn?: FaceBoxConfig;
  faceBoxOut?: FaceBoxConfig;
  entryBarrier: BarrierConfig;
  exitBarrier: BarrierConfig;
};

export type CardReaderConfig = {
  laneId: string;
  direction: "Entry" | "Exit";
  controllerId: string;
  door: number;
  reader: number;
};

export type TakControllerConfig = {
  id: string;
  host: string;
  port: number;
  oemCode?: number;
  serialNo?: string;
};

export type DevicesConfig = {
  simulateDevices: boolean;
  gates: GateConfig[];
  cardReaders: CardReaderConfig[];
  takControllers?: TakControllerConfig[];
};
