-- Add branch address (KH/EN) and phone number columns to public.branches
alter table public.branches
  add column if not exists address_kh text not null default '',
  add column if not exists address_en text not null default '',
  add column if not exists phone text not null default '';

update public.branches as b
set
  address_kh = v.address_kh,
  address_en = v.address_en,
  phone = v.phone,
  updated_at = now()
from (values
  ('BAN', 'សង្កាត់កំពង់ស្វាយ ក្រុងសិរីសោភ័ណ ខេត្តបន្ទាយមានជ័យ', 'Kampong Svay Sangkat, Serei Saophoan Municipality, Banteay Meanchey Province', '88168168'),
  ('BAT', 'ភូមិអូរតាគាំ១ សង្កាត់ទួលតាឯក ក្រុងបាត់ដំបង ខេត្តបាត់ដំបង', 'Ou Ta Kam Muoy Village, Tuol Ta Aek Sangkat, Battambang Municipality, Battambang Province', '88168168'),
  ('CHA', 'ផ្ទះលេខ៧ ភូមិទី៥ សង្កាត់វាលវង់ ក្រុងកំពង់ចាម ខេត្តកំពង់ចាម', 'House No. 7, Village 5, Veal Vong Sangkat, Kampong Cham Municipality, Kampong Cham Province', '88168168'),
  ('CHH', 'ភូមិទី២ សង្កាត់ខ្សាម ក្រុងកំពង់ឆ្នាំង ខេត្តកំពង់ឆ្នាំង', 'Village 2, Khsam Sangkat, Kampong Chhnang Municipality, Kampong Chhnang Province', '88168168'),
  ('KOH', 'ផ្លូវលេខ៤៨ សង្កាត់ស្មាច់មានជ័យ ក្រុងខេមរភូមិន្ទ ខេត្តកោះកុង', 'Street 48, Smach Mean Chey Sangkat, Khemara Phoumin Municipality, Koh Kong Province', '88168168'),
  ('KAN', 'ផ្ទះលេខ១៧២ ផ្លូវលេខ២១ សង្កាត់តាខ្មៅ ក្រុងតាខ្មៅ ខេត្តកណ្ដាល', 'House No. 172, Street 21, Ta Khmau Sangkat, Ta Khmau Municipality, Kandal Province', '88168168'),
  ('KAM', 'ផ្លូវជាតិលេខ៣ ភូមិក្រាំង សង្កាត់ក្រាំងអំពិល ក្រុងកំពត ខេត្តកំពត', 'National Road 3, Krang Village, Krang Ampil Sangkat, Kampot Municipality, Kampot Province', '88168168'),
  ('KRA', 'ភូមិផ្សារវែង សង្កាត់ក្រចេះ ក្រុងក្រចេះ ខេត្តក្រចេះ', 'Phsar Veaeng Village, Kracheh Sangkat, Kracheh Municipality, Kratie Province', '88168168'),
  ('MON', 'សង្កាត់ស្ពានមានជ័យ ក្រុងសែនមនោរម្យ ខេត្តមណ្ឌលគិរី', 'Spean Mean Chey Sangkat, Saen Monourom Municipality, Mondul Kiri Province', '88168168'),
  ('MONA', 'សង្កាត់ស្ពានមានជ័យ ក្រុងសែនមនោរម្យ ខេត្តមណ្ឌលគិរី', 'Spean Mean Chey Sangkat, Saen Monourom Municipality, Mondul Kiri Province', '88168168'),
  ('ODD', 'ភូមិដូនកែវសែនជ័យ សង្កាត់សំរោង ក្រុងសំរោង ខេត្តឧត្តរមានជ័យ', 'Doun Kaev Saen Chey Village, Samraong Sangkat, Samraong Municipality, Oddar Meanchey Province', '88168168'),
  ('PNP', 'ផ្ទះលេខ៣៨ ផ្លូវលេខ៦០៦ សង្កាត់បឹងកក់ទី២ ខណ្ឌទួលគោក រាជធានីភ្នំពេញ', 'House No. 38, Street 606, Boeng Kak Ti Pir Sangkat, Tuol Kouk Khan, Phnom Penh Capital', '88168168'),
  ('PNPA', 'ផ្ទះលេខ៣៨ ផ្លូវលេខ៦០៦ សង្កាត់បឹងកក់ទី២ ខណ្ឌទួលគោក រាជធានីភ្នំពេញ', 'House No. 38, Street 606, Boeng Kak Ti Pir Sangkat, Tuol Kouk Khan, Phnom Penh Capital', '88168168'),
  ('PRE', 'ភូមិលេខ៤ សង្កាត់កំពង់លាវ ក្រុងព្រៃវែង ខេត្តព្រៃវែង', 'Village 4, Kampong Leav Sangkat, Prey Veng Municipality, Prey Veng Province', '88168168'),
  ('PRH', 'ភូមិអណ្ដូងពោធិ៍ សង្កាត់កំពង់ប្រណាក ក្រុងព្រះវិហារ ខេត្តព្រះវិហារ', 'Andoung Pou Village, Kampong Pranak Sangkat, Preah Vihear Municipality, Preah Vihear Province', '88168168'),
  ('PUR', 'សង្កាត់ផ្ទះព្រៃ ក្រុងពោធិ៍សាត់ ខេត្តពោធិ៍សាត់', 'Phteah Prey Sangkat, Pursat Municipality, Pursat Province', '88168168'),
  ('ROT', 'ផ្ទះលេខ១៤០ ផ្លូវលេខ៥០ សង្កាត់បឹងកន្សែង ក្រុងបានលុង ខេត្តរតនគិរី', 'House No. 140, Street 50, Boeng Kansaeng Sangkat, Ban Lung Municipality, Ratanak Kiri Province', '88168168'),
  ('SIE', 'ភូមិទក្សិណខាងត្បូង សង្កាត់គោកចក ក្រុងសៀមរាប ខេត្តសៀមរាប', 'Taksen Khang Tboung Village, Kouk Chak Sangkat, Siem Reap Municipality, Siem Reap Province', '88168168'),
  ('SIH', 'ភូមិ២ សង្កាត់លេខ៤ ក្រុងព្រះសីហនុ ខេត្តព្រះសីហនុ', 'Village 2, Sangkat 4, Preah Sihanouk Municipality, Preah Sihanouk Province', '88168168'),
  ('SPE', 'ភូមិក្រាំងពលទេព សង្កាត់រកាធំ ក្រុងច្បារមន ខេត្តកំពង់ស្ពឺ', 'Krang Pol Tep Village, Roka Thum Sangkat, Chbar Mon Municipality, Kampong Speu Province', '88168168'),
  ('STU', 'ភូមិត្រពាំងព្រីង សង្កាត់ស្ទឹងត្រែង ក្រុងស្ទឹងត្រែង ខេត្តស្ទឹងត្រែង', 'Trapeang Pring Village, Stueng Traeng Sangkat, Stueng Traeng Municipality, Stung Treng Province', '88168168'),
  ('SVA', 'ផ្ទះលេខ១៤ ផ្លូវលេខ១០៧ ភូមិវាលយន្ត សង្កាត់ស្វាយរៀង ក្រុងស្វាយរៀង ខេត្តស្វាយរៀង', 'House No. 14, Street 107, Veal Yon Village, Svay Rieng Sangkat, Svay Rieng Municipality, Svay Rieng Province', '88168168'),
  ('TAK', 'សង្កាត់រកាក្រៅ ក្រុងដូនកែវ ខេត្តតាកែវ', 'Roka Krau Sangkat, Doun Kaev Municipality, Takeo Province', '88168168'),
  ('THO', 'ផ្ទះលេខ០៦ សង្កាត់ព្រែកតាហ៊ូ ក្រុងស្ទឹងសែន ខេត្តកំពង់ធំ', 'House No. 06, Preaek Ta Hu Sangkat, Stueng Saen Municipality, Kampong Thom Province', '88168168')
) as v(code, address_kh, address_en, phone)
where b.code = v.code;
