package in.autoed.classroom;

import android.app.admin.DeviceAdminReceiver;

/**
 * Makes the app eligible to be the device owner of a school tablet (see docs/classroom-ai/EXAM_SECURITY.md).
 * As device owner the exam lock is silent and strict (lock-task mode with every system feature off). It does
 * nothing on a phone that is not provisioned this way.
 */
public class ExamDeviceAdminReceiver extends DeviceAdminReceiver {
}
