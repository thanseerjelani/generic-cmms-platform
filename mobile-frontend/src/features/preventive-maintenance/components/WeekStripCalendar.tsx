import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Icon } from '../../../components/ui/Icon';
import { type Theme, useAppTheme } from '../../../constants/theme';
import type { PmCalendarItem } from '../types/pm.types';
import {
  formatMonthYear,
  getWeekDays,
  isoToLocalDateKey,
  toDateKey,
} from '../utils/pmUtils';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface DayAccent {
  dot: string;
  bg: string;
  border: string;
  text: string;
  rank: number;
}

interface WeekStripCalendarProps {
  anchorDate: Date;
  selectedDateKey: string;
  items: PmCalendarItem[];
  onSelectDateKey: (dateKey: string) => void;
  onShiftWeek: (deltaWeeks: number) => void;
  onJumpToday: () => void;
}

function getItemAccent(item: PmCalendarItem, theme: Theme): DayAccent {
  if (item.is_overdue || item.due_state === 'OVERDUE') {
    return {
      rank: 4,
      dot: theme.colors.danger,
      bg: theme.colors.dangerBg,
      border: theme.colors.dangerBorder,
      text: theme.colors.dangerText,
    };
  }
  if (item.due_state === 'DUE_TODAY' || item.due_state === 'DUE') {
    return {
      rank: 3,
      dot: theme.colors.warning,
      bg: theme.colors.warningBg,
      border: theme.colors.warningBorder,
      text: theme.colors.warningText,
    };
  }
  if (item.due_state === 'UPCOMING') {
    return {
      rank: 2,
      dot: theme.colors.primary,
      bg: theme.colors.primaryLight,
      border: theme.colors.primaryBorder,
      text: theme.colors.primary,
    };
  }
  return {
    rank: 1,
    dot: theme.colors.success,
    bg: theme.colors.successBg,
    border: theme.colors.successBorder,
    text: theme.colors.successText,
  };
}

export function WeekStripCalendar({
  anchorDate,
  selectedDateKey,
  items,
  onSelectDateKey,
  onShiftWeek,
  onJumpToday,
}: WeekStripCalendarProps) {
  const theme = useAppTheme();
  const weekDays = getWeekDays(anchorDate);
  const todayKey = toDateKey(new Date());

  const accentByDate = new Map<string, DayAccent>();
  for (const item of items) {
    const key = isoToLocalDateKey(item.due_at);
    const accent = getItemAccent(item, theme);
    const existing = accentByDate.get(key);
    if (!existing || accent.rank > existing.rank) {
      accentByDate.set(key, accent);
    }
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.card,
          borderBottomColor: theme.colors.cardBorder,
        },
      ]}
    >
      <View style={styles.monthNavRow}>
        <TouchableOpacity
          onPress={() => onShiftWeek(-1)}
          style={[
            styles.arrowBtn,
            {
              backgroundColor: theme.colors.primaryLight,
              borderColor: theme.colors.primaryBorder,
            },
          ]}
          accessibilityLabel="Previous week"
        >
          <Icon name="chevronLeft" size={15} color={theme.colors.primary} />
        </TouchableOpacity>

        <View style={styles.monthCenter}>
          <Text style={[styles.monthText, { color: theme.colors.textPrimary }]}>
            {formatMonthYear(anchorDate)}
          </Text>
          {selectedDateKey !== todayKey ? (
            <TouchableOpacity
              onPress={onJumpToday}
              style={[
                styles.todayPill,
                {
                  backgroundColor: theme.colors.primaryLight,
                  borderColor: theme.colors.primaryBorder,
                },
              ]}
            >
              <Text style={[styles.todayPillText, { color: theme.colors.primary }]}>
                Today
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={() => onShiftWeek(1)}
          style={[
            styles.arrowBtn,
            {
              backgroundColor: theme.colors.primaryLight,
              borderColor: theme.colors.primaryBorder,
            },
          ]}
          accessibilityLabel="Next week"
        >
          <Icon name="chevronRight" size={15} color={theme.colors.primary} />
        </TouchableOpacity>
      </View>

      <View style={styles.weekRow}>
        {weekDays.map((day) => {
          const key = toDateKey(day);
          const isSelected = key === selectedDateKey;
          const isToday = key === todayKey;
          const accent = accentByDate.get(key);

          const cellBg = isSelected
            ? theme.colors.primary
            : accent
              ? accent.bg
              : isToday
                ? theme.colors.primaryLight
                : theme.colors.background;

          const cellBorder = isSelected
            ? theme.colors.primary
            : isToday
              ? theme.colors.primary
              : accent
                ? accent.border
                : theme.colors.cardBorderSubtle;

          const numberColor = isSelected
            ? theme.colors.primaryText
            : accent
              ? accent.text
              : isToday
                ? theme.colors.primary
                : theme.colors.textPrimary;

          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.75}
              onPress={() => onSelectDateKey(key)}
              style={[
                styles.dayCell,
                {
                  backgroundColor: cellBg,
                  borderColor: cellBorder,
                },
                isSelected && theme.shadows.button,
              ]}
            >
              <Text
                style={[
                  styles.dayLabel,
                  {
                    color: isSelected
                      ? theme.colors.primaryText
                      : theme.colors.textMuted,
                  },
                ]}
              >
                {SHORT_WEEKDAYS[day.getDay()]}
              </Text>
              <Text style={[styles.dayNumber, { color: numberColor }]}>
                {day.getDate()}
              </Text>
              <View style={styles.dotSlot}>
                {accent ? (
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: isSelected
                          ? theme.colors.primaryText
                          : accent.dot,
                      },
                    ]}
                  />
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  arrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthText: {
    fontSize: 15,
    fontWeight: '700',
  },
  todayPill: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 9999,
    borderWidth: 1,
  },
  todayPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 5,
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
    gap: 2,
  },
  dayLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  dayNumber: {
    fontSize: 15,
    fontWeight: '800',
  },
  dotSlot: {
    height: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
});
