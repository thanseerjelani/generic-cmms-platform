# Work Orders

Owns the shared Work Order lifecycle and execution record. Work Orders can originate from a Work Request, PM occurrence, CBM alarm, PdM prediction, failed inspection or manual/emergency creation. Keep origin links typed and auditable; snapshot the selected procedure/checklist versions at execution time; enforce lifecycle transitions in the service layer. PM/CBM/PdM must request creation through an API/event and must not write these tables directly.
