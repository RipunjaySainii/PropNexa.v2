import { AppError } from '../../common/errors/app-error';

export interface ReraGateProject {
  isReraExempt: boolean;
  reraExemptionReason: string | null;
  reraRegistrationNumber: string | null;
}

export function assertReraGate(project: ReraGateProject): void {
  if (project.isReraExempt) {
    if (!project.reraExemptionReason || project.reraExemptionReason.trim().length === 0) {
      throw new AppError(
        'RERA_REQUIRED',
        'An exempt project requires a documented RERA exemption reason.',
      );
    }
    return;
  }

  if (!project.reraRegistrationNumber || project.reraRegistrationNumber.trim().length === 0) {
    throw new AppError(
      'RERA_REQUIRED',
      'Non-exempt projects require a RERA registration number before submission or approval.',
    );
  }
}
