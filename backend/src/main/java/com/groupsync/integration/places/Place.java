package com.groupsync.integration.places;

public record Place(String id, String name, String category, String address, Double distanceKm,
                    Long estimatedCostVnd, Boolean indoor, String openHours) {}
