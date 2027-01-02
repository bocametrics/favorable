import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';

const isNative = Capacitor.isNativePlatform();
const WidgetSnapshot = registerPlugin('WidgetSnapshot');

window.WavelengthNative = {
  isNative,
  platform:Capacitor.getPlatform(),
  getInstalledVersion: isNative && Capacitor.getPlatform() === 'ios' ? () => WidgetSnapshot.getInstalledVersion() : null,
  startupEvidence: isNative && Capacitor.getPlatform() === 'ios' ? {
    check: () => WidgetSnapshot.checkStartupEvidence(),
    recordTracker: () => WidgetSnapshot.recordTrackerPresence(),
  } : null,
  geolocation: isNative ? {
    checkPermissions: () => Geolocation.checkPermissions(),
    requestPermissions: options => Geolocation.requestPermissions(options),
    getCurrentPosition: options => Geolocation.getCurrentPosition(options),
  } : null,
  notifications: isNative ? {
    checkPermissions: () => LocalNotifications.checkPermissions(),
    requestPermissions: () => LocalNotifications.requestPermissions(),
    schedule: options => LocalNotifications.schedule({ ...options, noPrompt:true }),
    getPending: () => LocalNotifications.getPending(),
    cancel: options => LocalNotifications.cancel(options),
    addActionListener: callback => LocalNotifications.addListener('localNotificationActionPerformed', callback),
  } : null,
  widgets: isNative ? {
    publish: options => WidgetSnapshot.publish(options),
    takeHabitLink: () => WidgetSnapshot.takeWidgetHabitLink(),
  } : null,
};
