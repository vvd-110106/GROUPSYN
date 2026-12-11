import type { ImageSourceType } from '@/types/itinerary';

export const HERO_MEDIA = {
  mainGroup:
    'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80',
  secondaryTravel:
    'https://images.unsplash.com/photo-1539635278303-d4002c07eae3?auto=format&fit=crop&w=1000&q=80',
  diningSocial:
    'https://images.unsplash.com/photo-1511632765486-a01980e01a18?auto=format&fit=crop&w=1000&q=80',
  teamCollab:
    'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
  planningFlatlay:
    'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1000&q=80',
} as const;

const PHOTOS = {
  cafe1: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=900&q=80',
  cafe2: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=80',
  food1: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=80',
  food2: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=900&q=80',
  food3: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=900&q=80',
  art1: 'https://images.unsplash.com/photo-1518998053901-5348d3961a04?auto=format&fit=crop&w=900&q=80',
  art2: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=900&q=80',
  outdoor1: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=900&q=80',
  outdoor2: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
  outdoor3: 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1200&q=80',
  study1: 'https://images.unsplash.com/photo-1521587760476-6c12a4b040da?auto=format&fit=crop&w=900&q=80',
  study2: 'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?auto=format&fit=crop&w=900&q=80',
  work1: 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=900&q=80',
  groupWeekend: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1000&q=80',
  teamBonding: 'https://images.unsplash.com/photo-1528605248644-14dd04022da1?auto=format&fit=crop&w=1000&q=80',
  entertainment: 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?auto=format&fit=crop&w=1000&q=80',
  hanoi: 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?auto=format&fit=crop&w=1200&q=80',
  saigon: 'https://images.unsplash.com/photo-1583417319070-4a69db38a482?auto=format&fit=crop&w=1200&q=80',
} as const;

export interface ResolvedMedia {
  url: string;
  gallery: string[];
  imageSource: ImageSourceType;
}

export function resolvePlaceMedia(place: {
  name?: string;
  category?: string;
  imageUrl?: string;
  galleryUrls?: string[];
  imageSource?: ImageSourceType;
}): ResolvedMedia {
  if (place.imageUrl) {
    const gallery =
      place.galleryUrls && place.galleryUrls.length > 0 ? place.galleryUrls : [place.imageUrl];
    return {
      url: place.imageUrl,
      gallery,
      imageSource: place.imageSource || 'GOOGLE_PLACES',
    };
  }

  const text = `${place.category || ''} ${place.name || ''}`.toLowerCase();

  if (text.includes('cà phê') || text.includes('cafe') || text.includes('coffee')) {
    return {
      url: PHOTOS.cafe1,
      gallery: [PHOTOS.cafe1, PHOTOS.cafe2, HERO_MEDIA.diningSocial],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }
  if (text.includes('ẩm thực') || text.includes('phở') || text.includes('ăn') || text.includes('nhà hàng')) {
    return {
      url: PHOTOS.food1,
      gallery: [PHOTOS.food1, PHOTOS.food2, PHOTOS.food3],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }
  if (text.includes('nghệ thuật') || text.includes('bảo tàng') || text.includes('triển lãm')) {
    return {
      url: PHOTOS.art1,
      gallery: [PHOTOS.art1, PHOTOS.art2, PHOTOS.hanoi],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }
  if (text.includes('ngoài trời') || text.includes('công viên') || text.includes('dã ngoại') || text.includes('du lịch')) {
    return {
      url: PHOTOS.outdoor1,
      gallery: [PHOTOS.outdoor1, PHOTOS.outdoor3, PHOTOS.outdoor2],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }
  if (text.includes('giải trí') || text.includes('workshop') || text.includes('complex')) {
    return {
      url: PHOTOS.entertainment,
      gallery: [PHOTOS.entertainment, PHOTOS.art2, PHOTOS.food3],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }
  if (text.includes('học') || text.includes('thư viện') || text.includes('sách')) {
    return {
      url: PHOTOS.study1,
      gallery: [PHOTOS.study1, PHOTOS.study2, PHOTOS.work1],
      imageSource: 'CATEGORY_ILLUSTRATION',
    };
  }

  return {
    url: PHOTOS.hanoi,
    gallery: [PHOTOS.hanoi, HERO_MEDIA.secondaryTravel, PHOTOS.cafe2],
    imageSource: 'CATEGORY_ILLUSTRATION',
  };
}

export function resolveGroupCover(group: {
  name?: string;
  theme?: string;
  coverImageUrl?: string;
}): string {
  if (group.coverImageUrl) return group.coverImageUrl;
  const text = `${group.theme || ''} ${group.name || ''}`.toLowerCase();
  if (text.includes('dev') || text.includes('team') || text.includes('dự án') || text.includes('meeting')) {
    return HERO_MEDIA.teamCollab;
  }
  if (text.includes('weekend') || text.includes('explorer') || text.includes('du lịch') || text.includes('dã ngoại')) {
    return PHOTOS.groupWeekend;
  }
  if (text.includes('nghiên cứu') || text.includes('clb') || text.includes('học') || text.includes('study')) {
    return PHOTOS.study2;
  }
  if (text.includes('ẩm thực') || text.includes('dining')) {
    return HERO_MEDIA.diningSocial;
  }
  return PHOTOS.work1;
}

export function resolveItineraryCover(itinerary: {
  title?: string;
  destination?: string;
  coverImageUrl?: string;
}): string {
  if (itinerary.coverImageUrl) return itinerary.coverImageUrl;
  const text = `${itinerary.destination || ''} ${itinerary.title || ''}`.toLowerCase();
  if (text.includes('đống đa') || text.includes('team') || text.includes('workshop') || text.includes('bonding')) {
    return PHOTOS.teamBonding;
  }
  if (text.includes('đà nẵng') || text.includes('biển') || text.includes('phú quốc')) {
    return PHOTOS.outdoor2;
  }
  if (text.includes('sài gòn') || text.includes('hồ chí minh') || text.includes('tp.hcm')) {
    return PHOTOS.saigon;
  }
  if (text.includes('hà nội')) {
    return PHOTOS.hanoi;
  }
  return PHOTOS.outdoor3;
}

export const LANDING_MOOD_CATEGORIES = [
  {
    id: 'Cà phê',
    title: 'Cà phê & Làm việc nhóm',
    subtitle: 'Không gian yên tĩnh, Wi-Fi mạnh',
    count: '24+ gợi ý',
    imageUrl: PHOTOS.cafe1,
  },
  {
    id: 'Ẩm thực',
    title: 'Ẩm thực & Tụ tập bạn bè',
    subtitle: 'Đặc sản địa phương, dễ chia bill',
    count: '38+ gợi ý',
    imageUrl: PHOTOS.food1,
  },
  {
    id: 'Nghệ thuật',
    title: 'Bảo tàng & Triển lãm',
    subtitle: 'Trải nghiệm văn hóa trong nhà',
    count: '16+ gợi ý',
    imageUrl: PHOTOS.art1,
  },
  {
    id: 'Ngoài trời',
    title: 'Công viên & Dã ngoại',
    subtitle: 'Không khí thoáng đãng cuối tuần',
    count: '19+ gợi ý',
    imageUrl: PHOTOS.outdoor1,
  },
  {
    id: 'Giải trí',
    title: 'Workshop & Tổ hợp sáng tạo',
    subtitle: 'Hoạt động gắn kết nhóm nhỏ',
    count: '14+ gợi ý',
    imageUrl: PHOTOS.art2,
  },
  {
    id: 'Học tập',
    title: 'Thư viện & Ôn thi tập trung',
    subtitle: 'Chi phí tiết kiệm, yên tĩnh',
    count: '12+ gợi ý',
    imageUrl: PHOTOS.study1,
  },
] as const;

export const LANDING_FEATURED_PLACES = [
  {
    id: 'demo-1',
    name: 'Cà phê Yên · Quán Thánh',
    category: 'Cà phê',
    area: 'Ba Đình, Hà Nội',
    distanceKm: 2.1,
    estimatedCostVnd: 65000,
    score: 96,
    reason: 'Yên tĩnh, gần trung tâm, phù hợp nhóm 4–6 người.',
    imageUrl: PHOTOS.cafe1,
  },
  {
    id: 'demo-2',
    name: 'Bảo tàng Mỹ thuật Việt Nam',
    category: 'Nghệ thuật',
    area: 'Nguyễn Thái Học, Ba Đình',
    distanceKm: 3.4,
    estimatedCostVnd: 40000,
    score: 92,
    reason: 'Không gian trong nhà mát mẻ, tránh nắng mưa hiệu quả.',
    imageUrl: PHOTOS.art1,
  },
  {
    id: 'demo-3',
    name: 'Phở Thìn 13 Lò Đúc',
    category: 'Ẩm thực',
    area: 'Hai Bà Trưng, Hà Nội',
    distanceKm: 4.2,
    estimatedCostVnd: 90000,
    score: 90,
    reason: 'Phục vụ nhanh, tối ưu cho lịch trình ăn trưa giữa các chặng.',
    imageUrl: PHOTOS.food2,
  },
  {
    id: 'demo-4',
    name: 'Tổ hợp sáng tạo Complex 01',
    category: 'Giải trí',
    area: 'Tây Sơn, Đống Đa',
    distanceKm: 3.8,
    estimatedCostVnd: 150000,
    score: 91,
    reason: 'Nhiều workshop thủ công, quán cà phê và không gian chụp ảnh.',
    imageUrl: PHOTOS.art2,
  },
  {
    id: 'demo-5',
    name: 'Công viên Yên Sở',
    category: 'Ngoài trời',
    area: 'Hoàng Mai, Hà Nội',
    distanceKm: 8.5,
    estimatedCostVnd: 50000,
    score: 88,
    reason: 'Không gian xanh rộng bên hồ, lý tưởng cho picnic nhóm.',
    imageUrl: PHOTOS.outdoor1,
  },
] as const;
